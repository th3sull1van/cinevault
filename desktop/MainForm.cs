using System.Diagnostics;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace CineVault.Desktop;

/// <summary>
/// Lightweight native CineVault window using Microsoft Edge WebView2:
/// dark DWM title bar, borderless true fullscreen, and system tray keeping LAN active.
/// </summary>
public sealed class MainForm : Form
{
    private const int DwmwaUseImmersiveDarkMode = 20;

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

    private readonly ServerLauncher _launcher = new();
    private readonly WebView2 _webView = new() { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.FromArgb(20, 20, 20) };
    private readonly Panel _splashPanel = new() { Dock = DockStyle.Fill, BackColor = Color.FromArgb(20, 20, 20) };
    private readonly Label _splashLabel = new()
    {
        AutoSize = false,
        Dock = DockStyle.Fill,
        TextAlign = ContentAlignment.MiddleCenter,
        ForeColor = Color.White,
        Font = new Font("Segoe UI", 16f, FontStyle.Bold),
        Text = "CINEVAULT\n\nStarting local server...",
    };
    private readonly NotifyIcon _trayIcon;
    private readonly CancellationTokenSource _pipeCts = new();

    private bool _allowExit;
    private bool _shownTrayTip;
    private bool _isFullScreen;
    private FormBorderStyle _prevBorderStyle = FormBorderStyle.Sizable;
    private FormWindowState _prevWindowState = FormWindowState.Normal;
    private Rectangle _prevBounds;

    public MainForm()
    {
        Text = "CineVault";
        Width = 1360;
        Height = 820;
        MinimumSize = new Size(860, 560);
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Color.FromArgb(20, 20, 20);

        var iconPath = Path.Combine(AppContext.BaseDirectory, "cinevault.ico");
        if (File.Exists(iconPath))
        {
            Icon = new Icon(iconPath);
        }

        _splashPanel.Controls.Add(_splashLabel);
        Controls.Add(_webView);
        Controls.Add(_splashPanel);
        _splashPanel.BringToFront();

        _trayIcon = BuildTrayIcon();

        Load += OnFormLoad;
        FormClosing += OnFormClosing;
        Shown += (_, _) => ApplyDarkTitleBar();
        StartActivationPipeListener();
    }

    private NotifyIcon BuildTrayIcon()
    {
        var menu = new ContextMenuStrip();
        menu.Items.Add("Open CineVault", null, (_, _) => RestoreWindow());
        menu.Items.Add("Open in Browser", null, (_, _) => OpenExternal(_launcher.LocalUrl));
        menu.Items.Add("Copy Local Network (LAN) URL", null, (_, _) =>
        {
            var url = _launcher.GetLanUrl();
            Clipboard.SetText(url);
            _trayIcon?.ShowBalloonTip(2000, "CineVault", $"Link copied: {url}", ToolTipIcon.Info);
        });
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Restart Server", null, async (_, _) =>
        {
            _splashLabel.Text = "CINEVAULT\n\nRestarting server...";
            _splashPanel.Visible = true;
            _splashPanel.BringToFront();
            var ok = await _launcher.RestartAsync();
            if (ok && _webView.CoreWebView2 is not null)
            {
                _webView.CoreWebView2.Reload();
                _splashPanel.Visible = false;
            }
            else
            {
                _splashLabel.Text = "CINEVAULT\n\nFailed to restart Bun server.";
            }
        });
        menu.Items.Add("Exit (Stop Server)", null, (_, _) =>
        {
            _allowExit = true;
            Close();
        });

        var icon = new NotifyIcon
        {
            Text = "CineVault — Local Server Running",
            Icon = Icon ?? SystemIcons.Application,
            ContextMenuStrip = menu,
            Visible = true,
        };
        icon.DoubleClick += (_, _) => RestoreWindow();
        return icon;
    }

    private void ApplyDarkTitleBar()
    {
        try
        {
            int useDark = 1;
            DwmSetWindowAttribute(Handle, DwmwaUseImmersiveDarkMode, ref useDark, sizeof(int));
        }
        catch
        {
            // Older Windows versions ignore this attribute
        }
    }

    private async void OnFormLoad(object? sender, EventArgs e)
    {
        var ready = await _launcher.EnsureStartedAsync();
        if (!ready)
        {
            _splashLabel.Text = "CINEVAULT\n\nCould not start the Bun server.\nMake sure Bun is installed and the project folder is intact.";
            return;
        }

        try
        {
            var userDataDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "CineVault",
                "WebView2");
            var env = await CoreWebView2Environment.CreateAsync(null, userDataDir);
            await _webView.EnsureCoreWebView2Async(env);

            var core = _webView.CoreWebView2;
            core.Settings.AreDefaultContextMenusEnabled = true;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.AreBrowserAcceleratorKeysEnabled = true;

            core.ContainsFullScreenElementChanged += (_, _) => ToggleFullScreen(core.ContainsFullScreenElement);
            core.NewWindowRequested += (_, args) =>
            {
                args.Handled = true;
                OpenExternal(args.Uri);
            };
            core.NavigationStarting += (_, args) =>
            {
                // Open native player URI schemes (vlc://, infuse://, etc.) via the OS
                if (Uri.TryCreate(args.Uri, UriKind.Absolute, out var uri) &&
                    uri.Scheme is not ("http" or "https" or "about" or "data" or "blob"))
                {
                    args.Cancel = true;
                    OpenExternal(args.Uri);
                }
            };

            _webView.Source = new Uri(_launcher.LocalUrl);
            _splashPanel.Visible = false;
        }
        catch (Exception ex)
        {
            _splashLabel.Text = $"CINEVAULT\n\nFailed to initialize WebView2:\n{ex.Message}";
        }
    }

    private void ToggleFullScreen(bool fullScreen)
    {
        if (fullScreen == _isFullScreen) return;
        _isFullScreen = fullScreen;

        if (fullScreen)
        {
            _prevBorderStyle = FormBorderStyle;
            _prevWindowState = WindowState;
            _prevBounds = Bounds;
            FormBorderStyle = FormBorderStyle.None;
            WindowState = FormWindowState.Normal;
            Bounds = Screen.FromControl(this).Bounds;
        }
        else
        {
            FormBorderStyle = _prevBorderStyle;
            WindowState = _prevWindowState;
            if (_prevWindowState == FormWindowState.Normal)
            {
                Bounds = _prevBounds;
            }
        }
    }

    private void RestoreWindow()
    {
        if (InvokeRequired)
        {
            BeginInvoke(RestoreWindow);
            return;
        }
        Show();
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Activate();
    }

    private void OnFormClosing(object? sender, FormClosingEventArgs e)
    {
        if (!_allowExit && e.CloseReason == CloseReason.UserClosing)
        {
            e.Cancel = true;
            Hide();
            if (!_shownTrayTip)
            {
                _shownTrayTip = true;
                _trayIcon.ShowBalloonTip(
                    2500,
                    "CineVault is still running",
                    $"Server running on your local network ({_launcher.GetLanUrl()}). Right-click the tray icon to exit.",
                    ToolTipIcon.Info);
            }
            return;
        }

        _pipeCts.Cancel();
        _trayIcon.Visible = false;
        _trayIcon.Dispose();
        _launcher.Dispose();
    }

    private void StartActivationPipeListener()
    {
        Task.Run(async () =>
        {
            while (!_pipeCts.IsCancellationRequested)
            {
                try
                {
                    using var server = new NamedPipeServerStream(
                        Program.PipeName,
                        PipeDirection.In,
                        1,
                        PipeTransmissionMode.Byte,
                        PipeOptions.Asynchronous);
                    await server.WaitForConnectionAsync(_pipeCts.Token).ConfigureAwait(false);
                    RestoreWindow();
                }
                catch (OperationCanceledException)
                {
                    break;
                }
                catch
                {
                    await Task.Delay(300).ConfigureAwait(false);
                }
            }
        });
    }

    private static void OpenExternal(string url)
    {
        try
        {
            Process.Start(new ProcessStartInfo { FileName = url, UseShellExecute = true });
        }
        catch
        {
            // ignore
        }
    }
}
