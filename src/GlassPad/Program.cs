using System;
using System.Threading;
using System.Windows;
using System.Windows.Interop;
using Microsoft.Win32;
using Forms = System.Windows.Forms;
using Drawing = System.Drawing;

namespace GlassPad
{
    public static class Program
    {
        private const int HK_TOGGLE = 1, HK_CLEAR = 2, HK_PAUSE = 3;
        private const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";

        private static Settings _settings = null!;
        private static OverlayWindow _overlay = null!;
        private static Forms.NotifyIcon _tray = null!;
        private static Forms.ToolStripMenuItem _pauseItem = null!, _hideItem = null!, _startupItem = null!, _drawItem = null!;

        [STAThread]
        public static void Main()
        {
            using var mutex = new Mutex(true, "GlassPad.SingleInstance.v1", out bool first);
            if (!first)
            {
                Forms.MessageBox.Show("Glass Pad is already running.\nLook for its icon near the clock.\n\nPress Ctrl+Alt+Space to draw.",
                    "Glass Pad");
                return;
            }

            _settings = Settings.Load();
            var app = new Application { ShutdownMode = ShutdownMode.OnExplicitShutdown };

            _overlay = new OverlayWindow(_settings);
            _overlay.SourceInitialized += (_, __) => RegisterHotkeys();
            _overlay.Show();
            _overlay.ModeChanged += SyncMenu;

            SystemEvents.DisplaySettingsChanged += (_, __) =>
                _overlay.Dispatcher.BeginInvoke(System.Windows.Threading.DispatcherPriority.Background, new Action(_overlay.FitToScreens));

            BuildTray();
            if (!_overlay.ApplyCaptureSetting() && _settings.HideFromScreenShare)
                _tray.ShowBalloonTip(4000, "Glass Pad",
                    "This Windows version can't hide the ink from screen sharing. Students may see it.", Forms.ToolTipIcon.Warning);
            else
                _tray.ShowBalloonTip(3000, "Glass Pad is ready", "Press Ctrl+Alt+Space to write on your screen.", Forms.ToolTipIcon.Info);

            app.Exit += (_, __) =>
            {
                _tray.Visible = false;
                _tray.Dispose();
            };
            app.Run();
        }

        private static void RegisterHotkeys()
        {
            IntPtr h = _overlay.Handle;
            HwndSource.FromHwnd(h)!.AddHook(WndProc);
            uint mods = Native.MOD_CONTROL | Native.MOD_ALT | Native.MOD_NOREPEAT;

            var failed = new System.Collections.Generic.List<string>();
            if (!Native.RegisterHotKey(h, HK_TOGGLE, mods, 0x20 /* Space */)) failed.Add("Ctrl+Alt+Space");
            if (!Native.RegisterHotKey(h, HK_CLEAR, mods, 0x43 /* C */)) failed.Add("Ctrl+Alt+C");
            if (!Native.RegisterHotKey(h, HK_PAUSE, mods, 0x50 /* P */)) failed.Add("Ctrl+Alt+P");

            if (failed.Count > 0)
                _overlay.Dispatcher.BeginInvoke(new Action(() =>
                    _tray?.ShowBalloonTip(6000, "Glass Pad: shortcut in use",
                        $"Another app already uses {string.Join(", ", failed)}. Click the tray icon instead.",
                        Forms.ToolTipIcon.Warning)));
        }

        private static IntPtr WndProc(IntPtr hwnd, int msg, IntPtr wParam, IntPtr lParam, ref bool handled)
        {
            if (msg != Native.WM_HOTKEY) return IntPtr.Zero;
            switch (wParam.ToInt32())
            {
                case HK_TOGGLE: _overlay.ToggleDrawing(); break;
                case HK_CLEAR: _overlay.ClearAll(); break;
                case HK_PAUSE: _overlay.TogglePause(); break;
                default: return IntPtr.Zero;
            }
            handled = true;
            return IntPtr.Zero;
        }

        // ------------------------------------------------------------------ tray icon

        private static void BuildTray()
        {
            var menu = new Forms.ContextMenuStrip();

            _drawItem = new Forms.ToolStripMenuItem("Draw on screen\tCtrl+Alt+Space", null, (_, __) => _overlay.ToggleDrawing());
            _drawItem.Font = new Drawing.Font(_drawItem.Font, Drawing.FontStyle.Bold);
            menu.Items.Add(_drawItem);
            menu.Items.Add(new Forms.ToolStripMenuItem("Clear all ink\tCtrl+Alt+C", null, (_, __) => _overlay.ClearAll()));
            _pauseItem = new Forms.ToolStripMenuItem("Pause fading (pin ink)\tCtrl+Alt+P", null, (_, __) => _overlay.TogglePause());
            menu.Items.Add(_pauseItem);
            menu.Items.Add(new Forms.ToolStripSeparator());

            var fade = new Forms.ToolStripMenuItem("Ink fades after");
            foreach (int s in new[] { 5, 10, 15, 30, 60, 120, 0 })
            {
                int secs = s;
                var item = new Forms.ToolStripMenuItem(secs == 0 ? "Never (keep until cleared)" : $"{secs} seconds");
                item.Click += (_, __) => { _settings.FadeAfterSeconds = secs; _settings.Save(); _overlay.OnFadeSettingChanged(); SyncMenu(); };
                item.Tag = secs;
                fade.DropDownItems.Add(item);
            }
            menu.Items.Add(fade);

            var color = new Forms.ToolStripMenuItem("Pen colour");
            for (int i = 0; i < OverlayWindow.Palette.Length; i++)
            {
                int idx = i;
                var item = new Forms.ToolStripMenuItem($"{OverlayWindow.Palette[i].Name}\t{i + 1}");
                item.Click += (_, __) => { _overlay.SetColor(idx); SyncMenu(); };
                item.Tag = idx;
                color.DropDownItems.Add(item);
            }
            menu.Items.Add(color);

            var size = new Forms.ToolStripMenuItem("Pen size");
            foreach (var (label, w) in new[] { ("Fine", 2.0), ("Normal", 3.0), ("Bold", 5.0), ("Marker", 8.0) })
            {
                double width = w;
                var item = new Forms.ToolStripMenuItem(label);
                item.Click += (_, __) => { _overlay.SetPenWidth(width); SyncMenu(); };
                item.Tag = width;
                size.DropDownItems.Add(item);
            }
            menu.Items.Add(size);

            var tint = new Forms.ToolStripMenuItem("Glass look while drawing");
            foreach (var (label, level) in new[] { ("Invisible", 0), ("Light glass", 1), ("Frosted glass", 2) })
            {
                int lv = level;
                var item = new Forms.ToolStripMenuItem(label);
                item.Click += (_, __) => { _settings.GlassTint = lv; _settings.Save(); _overlay.RefreshGlass(); SyncMenu(); };
                item.Tag = lv;
                tint.DropDownItems.Add(item);
            }
            menu.Items.Add(tint);

            _hideItem = new Forms.ToolStripMenuItem("Hide ink from screen share", null, (_, __) =>
            {
                _settings.HideFromScreenShare = !_settings.HideFromScreenShare;
                _settings.Save();
                bool ok = _overlay.ApplyCaptureSetting();
                if (!ok && _settings.HideFromScreenShare)
                    Forms.MessageBox.Show("This version of Windows can't hide windows from screen sharing.\n(Needs Windows 10 version 2004 or newer.)", "Glass Pad");
                _overlay.RefreshStatus();
                SyncMenu();
            });
            menu.Items.Add(_hideItem);

            _startupItem = new Forms.ToolStripMenuItem("Start with Windows", null, (_, __) => { SetStartup(!IsStartup()); SyncMenu(); });
            menu.Items.Add(_startupItem);
            menu.Items.Add(new Forms.ToolStripSeparator());
            menu.Items.Add(new Forms.ToolStripMenuItem("How to use", null, (_, __) => ShowHelp()));
            menu.Items.Add(new Forms.ToolStripMenuItem("Exit Glass Pad", null, (_, __) => Application.Current.Shutdown()));

            menu.Opening += (_, __) => SyncMenu();

            _tray = new Forms.NotifyIcon
            {
                Icon = MakeIcon(),
                Text = "Glass Pad — Ctrl+Alt+Space to draw",
                ContextMenuStrip = menu,
                Visible = true,
            };
            _tray.MouseClick += (_, e) => { if (e.Button == Forms.MouseButtons.Left) _overlay.ToggleDrawing(); };
            SyncMenu();
        }

        private static void SyncMenu()
        {
            if (_tray == null) return;
            _drawItem.Checked = _overlay.IsDrawing;
            _pauseItem.Checked = _overlay.IsPaused;
            _hideItem.Checked = _settings.HideFromScreenShare;
            _startupItem.Checked = IsStartup();
            foreach (Forms.ToolStripItem top in _tray.ContextMenuStrip!.Items)
            {
                if (top is not Forms.ToolStripMenuItem m || m.DropDownItems.Count == 0) continue;
                foreach (Forms.ToolStripItem sub in m.DropDownItems)
                {
                    if (sub is not Forms.ToolStripMenuItem s) continue;
                    s.Checked = s.Tag switch
                    {
                        int v when m.Text == "Ink fades after" => v == _settings.FadeAfterSeconds,
                        int v when m.Text == "Pen colour" => v == _settings.ColorIndex,
                        int v when m.Text == "Glass look while drawing" => v == _settings.GlassTint,
                        double w => Math.Abs(w - _settings.PenWidth) < 0.01,
                        _ => false,
                    };
                }
            }
        }

        private static bool IsStartup()
        {
            try { using var k = Registry.CurrentUser.OpenSubKey(RunKey); return k?.GetValue("GlassPad") != null; }
            catch { return false; }
        }

        private static void SetStartup(bool on)
        {
            try
            {
                using var k = Registry.CurrentUser.CreateSubKey(RunKey);
                if (on) k.SetValue("GlassPad", $"\"{Environment.ProcessPath}\"");
                else k.DeleteValue("GlassPad", false);
            }
            catch (Exception ex) { Forms.MessageBox.Show("Couldn't change startup setting:\n" + ex.Message, "Glass Pad"); }
        }

        private static void ShowHelp()
        {
            Forms.MessageBox.Show(
                "Glass Pad: write on top of anything on your screen.\n\n" +
                "Ctrl+Alt+Space   start / stop drawing\n" +
                "Ctrl+Alt+C          clear all ink (works anytime)\n" +
                "Ctrl+Alt+P          pause / resume fading\n\n" +
                "While drawing:\n" +
                "  1 2 3 4    red / blue / black / green\n" +
                "  E              eraser on/off (pen's eraser end also works)\n" +
                "  Z              undo last stroke\n" +
                "  C              clear\n" +
                "  P              pin (pause fading)\n" +
                "  [  ]           thinner / thicker pen\n" +
                "  Esc           stop drawing\n\n" +
                "When you stop drawing, your clicks go straight through to your apps\n" +
                "and the ink keeps fading away on its own.\n\n" +
                "Click the tray icon to toggle drawing; right-click it for settings.",
                "How to use Glass Pad");
        }

        private static Drawing.Icon MakeIcon()
        {
            using var bmp = new Drawing.Bitmap(32, 32);
            using (var g = Drawing.Graphics.FromImage(bmp))
            {
                g.SmoothingMode = Drawing.Drawing2D.SmoothingMode.AntiAlias;
                using var glass = new Drawing.SolidBrush(Drawing.Color.FromArgb(235, 120, 180, 255));
                g.FillEllipse(glass, 1, 1, 30, 30);
                using var rim = new Drawing.Pen(Drawing.Color.White, 2);
                g.DrawEllipse(rim, 2, 2, 28, 28);
                using var ink = new Drawing.Pen(Drawing.Color.White, 3)
                { StartCap = Drawing.Drawing2D.LineCap.Round, EndCap = Drawing.Drawing2D.LineCap.Round };
                g.DrawBezier(ink, 8, 21, 12, 9, 17, 25, 24, 11);
            }
            IntPtr h = bmp.GetHicon();
            var icon = (Drawing.Icon)Drawing.Icon.FromHandle(h).Clone();
            Native.DestroyIcon(h);
            return icon;
        }
    }
}
