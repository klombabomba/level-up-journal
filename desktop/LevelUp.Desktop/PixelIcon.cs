using System.Drawing.Drawing2D;

namespace LevelUp.Desktop;

/// <summary>Builds the window icon from the same pixel head used in js/sprite.js.</summary>
internal static class PixelIcon
{
    private static readonly string[] Head =
    [
        "....ssssssssssO.",
        "...shSSSSSSSSSSO",
        "..shSOOOOSSOOOOO",
        "..shSSSSSSSSSSSO",
        "..shSWWKKSSWKKSO",
        ".OhSSWWKKSSWKKSO",
        "OHOSSWWWWSSWWWSO",
        "OSOSSSSSSSSSSMSO",
        "OSSOSSSSSSSSSSSO",
        ".OOSSSSSSSSSSSSO",
        "..OSSSSMMMMMSSSO",
        "..OsSSSSSSSSSSO.",
        "...OsSSSSSSSSsO.",
        "...OOssssssssOO.",
    ];

    private static readonly Dictionary<char, Color> Palette = new()
    {
        ['O'] = ColorTranslator.FromHtml("#8b5524"),
        ['S'] = ColorTranslator.FromHtml("#ffad60"),
        ['s'] = ColorTranslator.FromHtml("#c8843f"),
        ['h'] = ColorTranslator.FromHtml("#e0ac6a"),
        ['H'] = ColorTranslator.FromHtml("#ffe29e"),
        ['W'] = Color.White,
        ['K'] = Color.Black,
        ['M'] = ColorTranslator.FromHtml("#a86b3e"),
    };

    public static Icon Create()
    {
        const int scale = 2, size = 32;
        using var bmp = new Bitmap(size, size);
        using (var g = Graphics.FromImage(bmp))
        {
            g.InterpolationMode = InterpolationMode.NearestNeighbor;
            g.Clear(Color.Transparent);
            int ox = 0, oy = (size - Head.Length * scale) / 2;
            for (var y = 0; y < Head.Length; y++)
            for (var x = 0; x < Head[y].Length; x++)
            {
                if (!Palette.TryGetValue(Head[y][x], out var c)) continue;
                using var brush = new SolidBrush(c);
                g.FillRectangle(brush, ox + x * scale, oy + y * scale, scale, scale);
            }
        }
        return Icon.FromHandle(bmp.GetHicon());
    }
}
