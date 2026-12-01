using System;
using System.IO;
using System.Text.Json;

namespace GlassPad
{
    public class Settings
    {
        /// <summary>Seconds a stroke stays fully visible before it starts fading. 0 = never fade.</summary>
        public int FadeAfterSeconds { get; set; } = 15;

        /// <summary>How long the fade-out itself takes, in seconds.</summary>
        public double FadeDurationSeconds { get; set; } = 1.5;

        /// <summary>Hide the ink from screen sharing / recording (only you see it).</summary>
        public bool HideFromScreenShare { get; set; } = true;

        /// <summary>Glass tint strength while drawing: 0 = invisible, 1 = light, 2 = frosted.</summary>
        public int GlassTint { get; set; } = 1;

        public int ColorIndex { get; set; } = 0;

        public double PenWidth { get; set; } = 3.0;

        private static string FilePath =>
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "GlassPad", "settings.json");

        public static Settings Load()
        {
            try
            {
                if (File.Exists(FilePath))
                    return Sanitize(JsonSerializer.Deserialize<Settings>(File.ReadAllText(FilePath)) ?? new Settings());
            }
            catch { /* corrupt settings: fall back to defaults */ }
            return new Settings();
        }

        private static Settings Sanitize(Settings s)
        {
            if (!(s.PenWidth >= 1 && s.PenWidth <= 14)) s.PenWidth = 3;
            if (!(s.FadeDurationSeconds > 0 && s.FadeDurationSeconds <= 30)) s.FadeDurationSeconds = 1.5;
            if (s.FadeAfterSeconds < 0 || s.FadeAfterSeconds > 3600) s.FadeAfterSeconds = 15;
            if (s.GlassTint < 0 || s.GlassTint > 2) s.GlassTint = 1;
            if (s.ColorIndex < 0 || s.ColorIndex > 3) s.ColorIndex = 0;
            return s;
        }

        public void Save()
        {
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(FilePath)!);
                File.WriteAllText(FilePath, JsonSerializer.Serialize(this, new JsonSerializerOptions { WriteIndented = true }));
            }
            catch { /* not critical */ }
        }
    }
}
