namespace LevelUp.Desktop;

/// <summary>
/// Reads Qwen settings from a .env file (KEY=VALUE lines) or environment variables.
/// Search order for .env:
///   1. %APPDATA%\LevelUp\.env            (recommended for the installed app)
///   2. the exe folder and its parents     (so the project's root .env works while developing)
/// Real environment variables win over the file.
/// </summary>
public sealed record Settings(string ApiKey, string BaseUrl, string Model, bool OpenRouter, string? EnvPath)
{
    /// <summary>QWEN_REASONING=on keeps the model's "thinking" (slower). Off by default.</summary>
    public bool Reasoning { get; init; }

    /// <summary>Model tried once when the main one is busy (429/503). Empty = no retry.</summary>
    public string FallbackModel { get; init; } = "";

    public const string DefaultGeminiModel = "gemini-flash-lite-latest";
    public const string DefaultGeminiFallback = "gemini-3.5-flash-lite";
    public const string DefaultOpenRouterModel = "qwen/qwen3.7-flash";
    public const string DefaultDashScopeModel = "qwen-plus";

    public static string AppDataEnvPath =>
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "LevelUp", ".env");

    public static Settings Load()
    {
        var envPath = FindEnvFile();
        var file = envPath is null ? new Dictionary<string, string>() : Parse(envPath);
        string Get(string name) =>
            Environment.GetEnvironmentVariable(name) is { Length: > 0 } v ? v :
            file.TryGetValue(name, out var f) ? f : "";

        // Order: OpenRouter > Google AI Studio (Gemini) > DashScope. Same as server.js.
        var openRouterKey = Get("OPENROUTER_API_KEY");
        if (openRouterKey.Length > 0)
        {
            var model = Get("QWEN_MODEL");
            return new Settings(openRouterKey, "https://openrouter.ai/api/v1",
                model.Length > 0 ? model : DefaultOpenRouterModel, true, envPath)
            {
                Reasoning = Get("QWEN_REASONING").Equals("on", StringComparison.OrdinalIgnoreCase),
            };
        }

        var geminiKey = Get("GEMINI_API_KEY") is { Length: > 0 } gk ? gk : Get("GOOGLE_API_KEY");
        if (geminiKey.Length > 0)
        {
            var model = Get("GEMINI_MODEL");
            var fallback = Get("GEMINI_FALLBACK_MODEL");
            return new Settings(geminiKey, "https://generativelanguage.googleapis.com/v1beta/openai",
                model.Length > 0 ? model : DefaultGeminiModel, false, envPath)
            {
                FallbackModel = fallback.Length > 0 ? fallback : DefaultGeminiFallback,
            };
        }

        var dashKey = Get("QWEN_API_KEY") is { Length: > 0 } k ? k : Get("DASHSCOPE_API_KEY");
        var baseUrl = Get("QWEN_BASE_URL");
        var dashModel = Get("QWEN_MODEL");
        return new Settings(dashKey,
            (baseUrl.Length > 0 ? baseUrl : "https://dashscope-intl.aliyuncs.com/compatible-mode/v1").TrimEnd('/'),
            dashModel.Length > 0 ? dashModel : DefaultDashScopeModel, false, envPath);
    }

    private static string? FindEnvFile()
    {
        if (File.Exists(AppDataEnvPath)) return AppDataEnvPath;
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        for (var i = 0; i < 8 && dir is not null; i++, dir = dir.Parent)
        {
            var candidate = Path.Combine(dir.FullName, ".env");
            if (File.Exists(candidate)) return candidate;
        }
        return null;
    }

    private static Dictionary<string, string> Parse(string path)
    {
        var result = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var raw in File.ReadAllLines(path))
        {
            var line = raw.Trim();
            if (line.Length == 0 || line.StartsWith('#')) continue;
            var eq = line.IndexOf('=');
            if (eq <= 0) continue;
            var value = line[(eq + 1)..].Trim().Trim('"', '\'');
            result[line[..eq].Trim()] = value;
        }
        return result;
    }
}
