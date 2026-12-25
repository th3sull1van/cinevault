using System.IO.Pipes;

namespace CineVault.Desktop;

/// <summary>
/// Application entry point enforcing a single instance via Mutex + NamedPipe.
/// If CineVault is already running (or minimized to the tray), restores the existing window.
/// </summary>
internal static class Program
{
    private const string MutexName = "CineVault_Desktop_SingleInstance_Mutex";
    internal const string PipeName = "CineVault_Desktop_Activate_Pipe";

    [STAThread]
    private static void Main()
    {
        using var mutex = new Mutex(true, MutexName, out bool isFirstInstance);
        if (!isFirstInstance)
        {
            SignalExistingInstance();
            return;
        }

        ApplicationConfiguration.Initialize();
        Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);
        Application.Run(new MainForm());
    }

    private static void SignalExistingInstance()
    {
        try
        {
            using var client = new NamedPipeClientStream(".", PipeName, PipeDirection.Out);
            client.Connect(500);
            using var writer = new StreamWriter(client);
            writer.WriteLine("SHOW");
            writer.Flush();
        }
        catch
        {
            // ignore
        }
    }
}
