using System.Diagnostics;
using System.Net.Http;
using System.Net.NetworkInformation;
using System.Net.Sockets;

namespace CineVault.Desktop;

/// <summary>
/// Manages the background Bun server lifecycle (no console window):
/// locates the project root, checks `/api/health`, starts, restarts, and stops cleanly.
/// </summary>
public sealed class ServerLauncher : IDisposable
{
    private const int DefaultPort = 8096;
    private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(1.5) };
    private Process? _process;

    /// <summary>Local HTTP port used by the Bun server.</summary>
    public int Port { get; } = DefaultPort;

    /// <summary>Local base URL loaded in WebView2.</summary>
    public string LocalUrl => $"http://127.0.0.1:{Port}";

    /// <summary>Locates the CineVault project root containing `server/src/index.ts`.</summary>
    public static string? FindProjectRoot()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        for (int i = 0; i < 6 && dir is not null; i++)
        {
            if (File.Exists(Path.Combine(dir.FullName, "server", "src", "index.ts")))
            {
                return dir.FullName;
            }
            dir = dir.Parent;
        }
        return null;
    }

    /// <summary>Locates `bun.exe` on PATH or inside `%USERPROFILE%\.bun\bin`.</summary>
    public static string? FindBunExecutable()
    {
        var userProfile = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        var defaultBun = Path.Combine(userProfile, ".bun", "bin", "bun.exe");
        if (File.Exists(defaultBun)) return defaultBun;

        var pathEnv = Environment.GetEnvironmentVariable("PATH") ?? string.Empty;
        foreach (var entry in pathEnv.Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries))
        {
            var candidate = Path.Combine(entry.Trim(), "bun.exe");
            if (File.Exists(candidate)) return candidate;
        }
        return null;
    }

    /// <summary>Checks whether the server is already responding on `/api/health`.</summary>
    public async Task<bool> IsHealthyAsync()
    {
        try
        {
            using var res = await _http.GetAsync($"{LocalUrl}/api/health").ConfigureAwait(false);
            return res.IsSuccessStatusCode;
        }
        catch
        {
            return false;
        }
    }

    /// <summary>
    /// Ensures the Bun server is running. Connects to an existing instance if already healthy.
    /// </summary>
    public async Task<bool> EnsureStartedAsync(int timeoutMs = 12000)
    {
        if (await IsHealthyAsync().ConfigureAwait(false))
        {
            return true;
        }

        var root = FindProjectRoot();
        var bun = FindBunExecutable();
        if (root is null || bun is null)
        {
            return false;
        }

        StartProcess(bun, root);

        var sw = Stopwatch.StartNew();
        while (sw.ElapsedMilliseconds < timeoutMs)
        {
            if (await IsHealthyAsync().ConfigureAwait(false))
            {
                return true;
            }
            await Task.Delay(250).ConfigureAwait(false);
        }
        return false;
    }

    private void StartProcess(string bunExe, string rootDir)
    {
        StopOwnedProcess();

        var psi = new ProcessStartInfo
        {
            FileName = bunExe,
            Arguments = "run server/src/index.ts",
            WorkingDirectory = rootDir,
            UseShellExecute = false,
            CreateNoWindow = true,
            WindowStyle = ProcessWindowStyle.Hidden,
        };

        _process = Process.Start(psi);
    }

    /// <summary>Restarts the Bun server process owned by this desktop app.</summary>
    public async Task<bool> RestartAsync()
    {
        StopOwnedProcess();
        await Task.Delay(400).ConfigureAwait(false);
        return await EnsureStartedAsync().ConfigureAwait(false);
    }

    /// <summary>Returns the preferred private IPv4 LAN URL.</summary>
    public string GetLanUrl()
    {
        try
        {
            foreach (var ni in NetworkInterface.GetAllNetworkInterfaces())
            {
                if (ni.OperationalStatus != OperationalStatus.Up) continue;
                if (ni.NetworkInterfaceType is NetworkInterfaceType.Loopback or NetworkInterfaceType.Tunnel) continue;
                if (ni.Name.Contains("WSL", StringComparison.OrdinalIgnoreCase) ||
                    ni.Name.Contains("vEthernet", StringComparison.OrdinalIgnoreCase)) continue;

                foreach (var ua in ni.GetIPProperties().UnicastAddresses)
                {
                    if (ua.Address.AddressFamily != AddressFamily.InterNetwork) continue;
                    var ip = ua.Address.ToString();
                    if (ip.StartsWith("192.168.") || ip.StartsWith("10."))
                    {
                        return $"http://{ip}:{Port}";
                    }
                }
            }
        }
        catch
        {
            // ignore
        }
        return $"http://localhost:{Port}";
    }

    /// <summary>Stops only the Bun process started by this desktop app.</summary>
    public void StopOwnedProcess()
    {
        try
        {
            if (_process is { HasExited: false })
            {
                _process.Kill(entireProcessTree: true);
                _process.WaitForExit(2000);
            }
        }
        catch
        {
            // ignore
        }
        finally
        {
            _process?.Dispose();
            _process = null;
        }
    }

    /// <inheritdoc />
    public void Dispose()
    {
        StopOwnedProcess();
        _http.Dispose();
    }
}
