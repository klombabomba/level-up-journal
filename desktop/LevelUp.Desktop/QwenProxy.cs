using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace LevelUp.Desktop;

/// <summary>
/// C# port of server.js's /api/entry route: the page posts { text, name, topics },
/// this class builds the prompt from wwwroot/ai-prompt.txt (the same file server.js uses),
/// adds the API key and calls the AI provider. The key never reaches the web page.
/// No daily caps here: the desktop app is single-user.
/// </summary>
public sealed partial class QwenProxy(Settings settings, string promptPath)
{
    private static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(30) };
    private readonly string _prompt = File.Exists(promptPath) ? File.ReadAllText(promptPath) : "";

    public bool Enabled => settings.ApiKey.Length > 0 && _prompt.Length > 0;

    public string HealthJson() =>
        new JsonObject { ["ai"] = Enabled, ["model"] = settings.Model }.ToJsonString();

    [GeneratedRegex("^[a-z0-9-]{1,40}$")] private static partial Regex TopicId();
    [GeneratedRegex(@"[\u0000-\u001f]")] private static partial Regex Control();

    private static string Clean(JsonNode? n, int max)
    {
        var s = Control().Replace(n?.ToString() ?? "", " ");
        return (s.Length > max ? s[..max] : s).Trim();
    }

    // Same limit as server.js: keywords sent per skill (there is no skill limit).
    const int MaxKeywords = 12;

    public async Task<(int Status, string Body)> EntryAsync(string requestBody)
    {
        if (!Enabled)
            return (503, Error("No OPENROUTER_API_KEY / GEMINI_API_KEY found. Put it in " + Settings.AppDataEnvPath));

        JsonNode? input;
        try { input = JsonNode.Parse(requestBody); }
        catch (JsonException) { return (400, Error("Bad request")); }

        var text = Clean(input?["text"], 2000);
        var name = Clean(input?["name"], 24);
        if (name.Length == 0) name = "Buddy";
        var skills = new List<string>();
        // Every skill goes to the AI (there is no skill limit), so none is left out of the count.
        if (input?["topics"] is JsonArray list)
            foreach (var t in list)
            {
                var id = t?["id"]?.ToString() ?? "";
                if (!TopicId().IsMatch(id)) continue;
                var kws = (t?["keywords"] as JsonArray)?.Take(MaxKeywords).Select(k => Clean(k, 30)) ?? [];
                var bad = t?["negative"]?.GetValueKind() == System.Text.Json.JsonValueKind.True ? " [bad habit]" : "";
                skills.Add($"- {id}: {Clean(t?["name"], 40)}{bad} (keywords: {string.Join(", ", kws)})");
            }
        if (text.Length == 0 || skills.Count == 0) return (400, Error("text and topics required"));

        // A few short lines the page builds from the journal (streak, skill levels, recent entries).
        var memory = new List<string>();
        if (input?["memory"] is JsonArray mem)
            foreach (var line in mem.Take(14))
            {
                var l = Clean(line, 220);
                if (l.Length > 0) memory.Add("- " + l);
            }
        var system = _prompt.Replace("{{NAME}}", name).Replace("{{SKILLS}}", string.Join("\n", skills))
            .Replace("{{MEMORY}}", memory.Count > 0 ? string.Join("\n", memory) : "(nothing yet: this is one of their first entries)");
        var payload = new JsonObject
        {
            ["messages"] = new JsonArray(
                new JsonObject { ["role"] = "system", ["content"] = system },
                new JsonObject { ["role"] = "user", ["content"] = text }),
            ["temperature"] = 0.2,
            ["max_tokens"] = 500,
        };
        if (settings.BaseUrl.Contains("dashscope"))
            payload["response_format"] = new JsonObject { ["type"] = "json_object" };
        // Thinking models (qwen3.x) take 5-20 s with reasoning on and ~1 s with it off.
        if (settings.OpenRouter && !settings.Reasoning)
            payload["reasoning"] = new JsonObject { ["enabled"] = false };

        try
        {
            var (status, body) = await SendAsync(payload, settings.Model);
            // Busy model (429 rate limit / 503 high demand): try the fallback model once.
            if ((status == 429 || status == 503) && settings.FallbackModel.Length > 0 && settings.FallbackModel != settings.Model)
                (status, body) = await SendAsync(payload, settings.FallbackModel);
            if (status != 200) return (502, Error("AI provider HTTP " + status));
            var content = JsonNode.Parse(body)?["choices"]?[0]?["message"]?["content"]?.ToString();
            return content is null ? (502, Error("Empty AI reply")) : (200, new JsonObject { ["content"] = content }.ToJsonString());
        }
        catch (Exception ex)
        {
            return (502, Error("AI request failed: " + ex.Message));
        }
    }

    private async Task<(int, string)> SendAsync(JsonObject payload, string model)
    {
        payload["model"] = model;
        using var req = new HttpRequestMessage(HttpMethod.Post, settings.BaseUrl + "/chat/completions")
        {
            Content = new StringContent(payload.ToJsonString(), Encoding.UTF8, "application/json"),
        };
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", settings.ApiKey);
        if (settings.OpenRouter)
        {
            req.Headers.Add("HTTP-Referer", "https://levelup.local");
            req.Headers.Add("X-Title", "Level Up Journal");
        }
        using var res = await Http.SendAsync(req);
        return ((int)res.StatusCode, await res.Content.ReadAsStringAsync());
    }

    private static string Error(string message) => new JsonObject { ["error"] = message }.ToJsonString();
}
