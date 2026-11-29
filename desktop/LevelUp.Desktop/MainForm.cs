using System.Diagnostics;
using System.Text;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace LevelUp.Desktop;

/// <summary>
/// Window hosting the web game in WebView2.
/// Every request to https://levelup.local/ is answered from C#:
///   /api/health, /api/entry -> QwenProxy (same contract as server.js)
///   anything else           -> files from the wwwroot folder next to the exe
/// Journal data (localStorage) is kept in %LOCALAPPDATA%\LevelUp\WebView2.
/// </summary>
public sealed class MainForm : Form
{
    private const string Origin = "https://levelup.local";

    private static readonly Dictionary<string, string> Mime = new(StringComparer.OrdinalIgnoreCase)
    {
        [".html"] = "text/html; charset=utf-8",
        [".js"] = "text/javascript; charset=utf-8",
        [".css"] = "text/css; charset=utf-8",
        [".json"] = "application/json",
        [".png"] = "image/png",
        [".svg"] = "image/svg+xml",
        [".ico"] = "image/x-icon",
        [".woff2"] = "font/woff2",
    };

    private readonly WebView2 _web = new() { Dock = DockStyle.Fill };
    private readonly string _webRoot = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "wwwroot"));
    private readonly QwenProxy _qwen = new(Settings.Load(), Path.Combine(AppContext.BaseDirectory, "wwwroot", "ai-prompt.txt"));

    public MainForm()
    {
        Text = "Level Up Journal";
        ClientSize = new Size(1280, 860);
        MinimumSize = new Size(420, 600);
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = ColorTranslator.FromHtml("#fbf1df");
        Icon = PixelIcon.Create();
        Controls.Add(_web);
        Load += async (_, _) => await InitAsync();
    }

    private async Task InitAsync()
    {
        try
        {
            var dataDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "LevelUp", "WebView2");
            var env = await CoreWebView2Environment.CreateAsync(null, dataDir);
            await _web.EnsureCoreWebView2Async(env);
        }
        catch (WebView2RuntimeNotFoundException)
        {
            MessageBox.Show(this,
                "Level Up needs the Microsoft Edge WebView2 Runtime.\nInstall it from https://go.microsoft.com/fwlink/p/?LinkId=2124703 and start the app again.",
                "WebView2 missing", MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
            return;
        }

        var core = _web.CoreWebView2;
        core.Settings.IsStatusBarEnabled = false;
#if !DEBUG
        core.Settings.AreDevToolsEnabled = false;
        core.Settings.AreDefaultContextMenusEnabled = false;
#endif
        core.AddWebResourceRequestedFilter(Origin + "/*", CoreWebView2WebResourceContext.All);
        core.WebResourceRequested += OnWebResourceRequested;

        // Links that try to open a new window go to the real browser (http/https only).
        core.NewWindowRequested += (_, e) =>
        {
            e.Handled = true;
            if (Uri.TryCreate(e.Uri, UriKind.Absolute, out var u) && (u.Scheme == "https" || u.Scheme == "http"))
                Process.Start(new ProcessStartInfo(u.ToString()) { UseShellExecute = true });
        };
        core.DocumentTitleChanged += (_, _) => Text = core.DocumentTitle;

        core.Navigate(Origin + "/index.html");
    }

    private async void OnWebResourceRequested(object? sender, CoreWebView2WebResourceRequestedEventArgs e)
    {
        var deferral = e.GetDeferral();
        try
        {
            var path = Uri.UnescapeDataString(new Uri(e.Request.Uri).AbsolutePath);

            if (path == "/api/health")
            {
                e.Response = Respond(200, "OK", _qwen.HealthJson(), "application/json");
            }
            else if (path == "/api/entry" && e.Request.Method == "POST")
            {
                // Read the body before awaiting anything else.
                var body = "";
                if (e.Request.Content is { } stream)
                    using (var reader = new StreamReader(stream, Encoding.UTF8)) body = reader.ReadToEnd();
                var (status, text) = await _qwen.EntryAsync(body);
                e.Response = Respond(status, status == 200 ? "OK" : "Error", text, "application/json");
            }
            else
            {
                e.Response = ServeFile(path);
            }
        }
        catch (Exception ex)
        {
            e.Response = Respond(500, "Error", ex.Message, "text/plain");
        }
        finally
        {
            deferral.Complete();
        }
    }

    private CoreWebView2WebResourceResponse ServeFile(string path)
    {
        if (path is "" or "/") path = "/index.html";
        var full = Path.GetFullPath(Path.Combine(_webRoot, path.TrimStart('/')));
        if (!full.StartsWith(_webRoot + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) || !File.Exists(full))
            return Respond(404, "Not Found", "Not found", "text/plain");

        var type = Mime.GetValueOrDefault(Path.GetExtension(full), "application/octet-stream");
        return _web.CoreWebView2.Environment.CreateWebResourceResponse(
            new MemoryStream(File.ReadAllBytes(full)), 200, "OK", $"Content-Type: {type}\r\nCache-Control: no-store");
    }

    private CoreWebView2WebResourceResponse Respond(int status, string reason, string body, string type) =>
        _web.CoreWebView2.Environment.CreateWebResourceResponse(
            new MemoryStream(Encoding.UTF8.GetBytes(body)), status, reason, $"Content-Type: {type}\r\nCache-Control: no-store");
}
