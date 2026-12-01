using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Ink;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Shapes;
using System.Windows.Threading;
using Forms = System.Windows.Forms;

namespace GlassPad
{
    /// <summary>
    /// A borderless, always-on-top, transparent window covering every monitor.
    /// Draw mode: faint glass tint over each monitor's work area (taskbar stays clickable),
    ///            pen/mouse draws ink.
    /// Idle mode: fully click-through, ink stays visible and keeps fading.
    /// </summary>
    public class OverlayWindow : Window
    {
        public static readonly (string Name, Color Color)[] Palette =
        {
            ("Red", Color.FromRgb(0xE5, 0x39, 0x35)),
            ("Blue", Color.FromRgb(0x1E, 0x63, 0xE9)),
            ("Black", Color.FromRgb(0x11, 0x11, 0x11)),
            ("Green", Color.FromRgb(0x18, 0x9A, 0x3C)),
        };

        private sealed class StrokeInfo
        {
            public double Born;      // seconds on the monotonic clock
            public Color BaseColor;
        }

        private static readonly Stopwatch Clock = Stopwatch.StartNew();
        private static double Now => Clock.Elapsed.TotalSeconds;

        private readonly Settings _settings;
        private readonly Grid _root = new Grid();
        private readonly Canvas _glass = new Canvas();
        private readonly InkCanvas _canvas = new InkCanvas();
        private readonly Border _pill = new Border();
        private readonly TextBlock _pillText = new TextBlock();
        private readonly Dictionary<Stroke, StrokeInfo> _info = new Dictionary<Stroke, StrokeInfo>();
        private readonly List<Stroke> _order = new List<Stroke>();
        private readonly DispatcherTimer _fadeTimer;
        private readonly DispatcherTimer _toastTimer;

        private IntPtr _hwnd;
        private IntPtr _previousForeground;
        private double? _pausedAt;
        private bool _eraser;

        public bool IsDrawing { get; private set; }
        public bool IsPaused => _pausedAt.HasValue;
        public bool CaptureHidden { get; private set; }

        public event Action? ModeChanged;

        public OverlayWindow(Settings settings)
        {
            _settings = settings;

            Title = "Glass Pad";
            WindowStyle = WindowStyle.None;
            AllowsTransparency = true;
            Background = Brushes.Transparent;
            ResizeMode = ResizeMode.NoResize;
            ShowInTaskbar = false;
            ShowActivated = false;
            Topmost = true;
            Left = SystemParameters.VirtualScreenLeft;
            Top = SystemParameters.VirtualScreenTop;
            Width = SystemParameters.VirtualScreenWidth;
            Height = SystemParameters.VirtualScreenHeight;

            // Glass tint layer (only painted while drawing; pixels with alpha 0 are click-through).
            _glass.IsHitTestVisible = false;
            _glass.Visibility = Visibility.Collapsed;

            // Ink surface
            _canvas.Background = Brushes.Transparent;
            _canvas.EditingMode = InkCanvasEditingMode.None;
            _canvas.EditingModeInverted = InkCanvasEditingMode.EraseByStroke; // pen's eraser end
            _canvas.UseCustomCursor = true;
            _canvas.Cursor = Cursors.Arrow;
            Stylus.SetIsPressAndHoldEnabled(_canvas, false);
            Stylus.SetIsFlicksEnabled(_canvas, false);
            Stylus.SetIsTapFeedbackEnabled(_canvas, false);
            Stylus.SetIsTouchFeedbackEnabled(_canvas, false);
            ApplyPen();
            _canvas.Strokes.StrokesChanged += OnStrokesChanged;

            // Status pill (top centre of the primary screen)
            _pillText.Foreground = Brushes.White;
            _pillText.FontSize = 13;
            _pillText.FontFamily = new FontFamily("Segoe UI");
            _pill.Child = _pillText;
            _pill.Background = new SolidColorBrush(Color.FromArgb(0xCC, 0x20, 0x24, 0x2C));
            _pill.CornerRadius = new CornerRadius(14);
            _pill.Padding = new Thickness(14, 6, 14, 6);
            _pill.HorizontalAlignment = HorizontalAlignment.Left;
            _pill.VerticalAlignment = VerticalAlignment.Top;
            _pill.IsHitTestVisible = false;
            _pill.Visibility = Visibility.Collapsed;
            _pill.SizeChanged += (_, __) => PlacePill();

            _root.Children.Add(_glass);
            _root.Children.Add(_canvas);
            _root.Children.Add(_pill);
            _root.Background = null; // never hit-testable by itself
            Content = _root;

            _fadeTimer = new DispatcherTimer(DispatcherPriority.Render) { Interval = TimeSpan.FromMilliseconds(40) };
            _fadeTimer.Tick += (_, __) => FadeTick();

            _toastTimer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(1.6) };
            _toastTimer.Tick += (_, __) => { _toastTimer.Stop(); UpdatePill(); };

            KeyDown += OnKeyDown;
            Deactivated += (_, __) => { if (IsDrawing) BringToTop(); };
            DpiChanged += (_, __) => Dispatcher.BeginInvoke(DispatcherPriority.Background, new Action(FitToScreens));
        }

        // ---------------------------------------------------------------- window plumbing

        protected override void OnSourceInitialized(EventArgs e)
        {
            // Set everything up BEFORE base raises SourceInitialized (Program registers hotkeys there).
            _hwnd = new WindowInteropHelper(this).Handle;
            long ex = Native.GetExStyle(_hwnd);
            ex |= Native.WS_EX_TOOLWINDOW | Native.WS_EX_LAYERED | Native.WS_EX_TRANSPARENT | Native.WS_EX_NOACTIVATE;
            Native.SetExStyle(_hwnd, ex);
            ApplyCaptureSetting();
            base.OnSourceInitialized(e);
            FitToScreens();
        }

        public IntPtr Handle => _hwnd != IntPtr.Zero ? _hwnd : new WindowInteropHelper(this).Handle;

        private double DpiScale
        {
            get
            {
                double s = VisualTreeHelper.GetDpi(this).DpiScaleX;
                return s > 0 ? s : 1.0;
            }
        }

        /// <summary>Cover the whole virtual desktop (physical pixels) and rebuild the glass panes.</summary>
        public void FitToScreens()
        {
            if (_hwnd == IntPtr.Zero) return;
            var vs = Forms.SystemInformation.VirtualScreen;
            Native.SetWindowPos(_hwnd, Native.HWND_TOPMOST, vs.X, vs.Y, vs.Width, vs.Height, Native.SWP_NOACTIVATE);

            double k = DpiScale;
            _glass.Children.Clear();
            foreach (var scr in Forms.Screen.AllScreens)
            {
                var wa = scr.WorkingArea; // excludes the taskbar, so it stays clickable
                var pane = new Rectangle { Width = wa.Width / k, Height = wa.Height / k };
                Canvas.SetLeft(pane, (wa.X - vs.X) / k);
                Canvas.SetTop(pane, (wa.Y - vs.Y) / k);
                _glass.Children.Add(pane);
            }
            ApplyGlassBrush();
            PlacePill();
        }

        private void PlacePill()
        {
            if (_hwnd == IntPtr.Zero || Forms.Screen.PrimaryScreen == null) return;
            var vs = Forms.SystemInformation.VirtualScreen;
            var wa = Forms.Screen.PrimaryScreen.WorkingArea;
            double k = DpiScale;
            double left = (wa.X - vs.X) / k + (wa.Width / k - _pill.ActualWidth) / 2;
            double top = (wa.Y - vs.Y) / k + 10;
            _pill.Margin = new Thickness(Math.Max(0, left), top, 0, 0);
        }

        private void BringToTop() =>
            Native.SetWindowPos(_hwnd, Native.HWND_TOPMOST, 0, 0, 0, 0,
                Native.SWP_NOMOVE | Native.SWP_NOSIZE | Native.SWP_NOACTIVATE);

        /// <summary>Returns false if Windows refused (older than Windows 10 2004).</summary>
        public bool ApplyCaptureSetting()
        {
            if (_hwnd == IntPtr.Zero) return true;
            bool ok = Native.SetWindowDisplayAffinity(_hwnd,
                _settings.HideFromScreenShare ? Native.WDA_EXCLUDEFROMCAPTURE : Native.WDA_NONE);
            CaptureHidden = _settings.HideFromScreenShare && ok;
            return ok;
        }

        // ---------------------------------------------------------------- draw mode on/off

        public void ToggleDrawing()
        {
            if (IsDrawing) StopDrawing(); else StartDrawing();
        }

        public void StartDrawing()
        {
            if (IsDrawing) return;
            IsDrawing = true;

            IntPtr fg = Native.GetForegroundWindow();
            _previousForeground = (fg != _hwnd && !Native.IsShellWindow(fg)) ? fg : IntPtr.Zero;

            long ex = Native.GetExStyle(_hwnd);
            ex &= ~(long)(Native.WS_EX_TRANSPARENT | Native.WS_EX_NOACTIVATE);
            Native.SetExStyle(_hwnd, ex);

            ApplyGlassBrush();
            _glass.Visibility = Visibility.Visible;
            _eraser = false;
            ApplyEditingMode();

            Native.SetWindowPos(_hwnd, Native.HWND_TOPMOST, 0, 0, 0, 0,
                Native.SWP_NOMOVE | Native.SWP_NOSIZE | Native.SWP_SHOWWINDOW);
            Activate();
            Native.SetForegroundWindow(_hwnd);
            Keyboard.Focus(_canvas);

            UpdatePill();
            ModeChanged?.Invoke();
        }

        public void StopDrawing()
        {
            if (!IsDrawing) return;
            IsDrawing = false;

            _canvas.EditingMode = InkCanvasEditingMode.None;
            _canvas.Cursor = Cursors.Arrow;
            _glass.Visibility = Visibility.Collapsed;

            long ex = Native.GetExStyle(_hwnd);
            ex |= Native.WS_EX_TRANSPARENT | Native.WS_EX_NOACTIVATE;
            Native.SetExStyle(_hwnd, ex);

            // Give focus back to the app you were in, but only if we still hold it.
            if (Native.GetForegroundWindow() == _hwnd)
            {
                if (_previousForeground != IntPtr.Zero && Native.IsWindow(_previousForeground))
                    Native.SetForegroundWindow(_previousForeground);
                else
                    Native.SetForegroundWindow(Native.GetShellWindow()); // desktop: never leave the invisible overlay focused
            }
            _previousForeground = IntPtr.Zero;

            UpdatePill();
            ModeChanged?.Invoke();
        }

        private void ApplyGlassBrush()
        {
            // Alpha must be > 0, otherwise clicks fall through the "holes".
            byte alpha = _settings.GlassTint switch { 0 => 1, 2 => 46, _ => 20 };
            var brush = new SolidColorBrush(Color.FromArgb(alpha, 255, 255, 255));
            brush.Freeze();
            foreach (UIElement child in _glass.Children)
                if (child is Rectangle r) r.Fill = brush;
        }

        public void RefreshGlass() => ApplyGlassBrush();

        private void ApplyEditingMode()
        {
            if (!IsDrawing) return;
            _canvas.EditingMode = _eraser ? InkCanvasEditingMode.EraseByStroke : InkCanvasEditingMode.Ink;
            _canvas.Cursor = _eraser ? Cursors.Hand : Cursors.Pen;
        }

        // ---------------------------------------------------------------- pen

        public void SetColor(int index)
        {
            if (index < 0 || index >= Palette.Length) return;
            _settings.ColorIndex = index;
            _settings.Save();
            _eraser = false;
            ApplyPen();
            ApplyEditingMode();
            Toast($"{Palette[index].Name} pen");
        }

        public void SetPenWidth(double w)
        {
            _settings.PenWidth = Math.Max(1, Math.Min(14, w));
            _settings.Save();
            ApplyPen();
            Toast($"Pen size {_settings.PenWidth:0}");
        }

        private void ApplyPen()
        {
            int i = Math.Max(0, Math.Min(Palette.Length - 1, _settings.ColorIndex));
            _canvas.DefaultDrawingAttributes = new DrawingAttributes
            {
                Color = Palette[i].Color,
                Width = _settings.PenWidth,
                Height = _settings.PenWidth,
                FitToCurve = true,
                IgnorePressure = false,
                StylusTip = StylusTip.Ellipse,
            };
        }

        // ---------------------------------------------------------------- ink lifetime

        private void OnStrokesChanged(object? sender, StrokeCollectionChangedEventArgs e)
        {
            double now = Now;
            foreach (Stroke s in e.Removed)
            {
                _info.Remove(s);
                _order.Remove(s);
            }
            foreach (Stroke s in e.Added)
            {
                if (_info.ContainsKey(s)) continue;
                _info[s] = new StrokeInfo { Born = now, BaseColor = s.DrawingAttributes.Color };
                _order.Add(s);
            }
            UpdateFadeTimer();
        }

        private void UpdateFadeTimer()
        {
            bool run = _info.Count > 0 && !IsPaused && _settings.FadeAfterSeconds > 0;
            if (run && !_fadeTimer.IsEnabled) _fadeTimer.Start();
            else if (!run && _fadeTimer.IsEnabled) _fadeTimer.Stop();
        }

        private void FadeTick()
        {
            if (_info.Count == 0 || IsPaused || _settings.FadeAfterSeconds <= 0) { UpdateFadeTimer(); return; }

            double now = Now;
            double hold = _settings.FadeAfterSeconds;
            double fade = Math.Max(0.1, _settings.FadeDurationSeconds);
            List<Stroke>? dead = null;

            foreach (var kv in _info)
            {
                double age = now - kv.Value.Born;
                if (age <= hold) continue;
                double t = (age - hold) / fade;
                if (t >= 1) { (dead ??= new List<Stroke>()).Add(kv.Key); continue; }
                Color c = kv.Value.BaseColor;
                byte a = (byte)(c.A * (1 - t));
                if (kv.Key.DrawingAttributes.Color.A != a)
                    kv.Key.DrawingAttributes.Color = Color.FromArgb(a, c.R, c.G, c.B);
            }

            if (dead != null)
                foreach (Stroke s in dead)
                    _canvas.Strokes.Remove(s); // StrokesChanged cleans up the dictionaries
        }

        /// <summary>Call after the fade-time setting changes: every stroke gets a fresh, full-strength timer.</summary>
        public void OnFadeSettingChanged()
        {
            double now = Now;
            foreach (var kv in _info)
            {
                kv.Key.DrawingAttributes.Color = kv.Value.BaseColor;
                kv.Value.Born = now;
            }
            if (_pausedAt.HasValue) _pausedAt = now;
            UpdateFadeTimer();
            UpdatePill();
        }

        public void ClearAll()
        {
            _canvas.Strokes.Clear();
            _info.Clear();
            _order.Clear();
            UpdateFadeTimer();
            Toast("Cleared");
        }

        public void Undo()
        {
            if (_order.Count == 0) return;
            Stroke last = _order[_order.Count - 1];
            if (_canvas.Strokes.Contains(last)) _canvas.Strokes.Remove(last);
            else { _order.RemoveAt(_order.Count - 1); _info.Remove(last); }
        }

        public void TogglePause()
        {
            double now = Now;
            if (_pausedAt.HasValue)
            {
                // Time spent paused doesn't count. Strokes drawn during the pause start fresh now.
                double pausedAt = _pausedAt.Value;
                double pausedFor = now - pausedAt;
                foreach (StrokeInfo info in _info.Values)
                    info.Born = info.Born >= pausedAt ? now : info.Born + pausedFor;
                _pausedAt = null;
                Toast("Fading resumed");
            }
            else
            {
                _pausedAt = now;
                double hold = Math.Max(0, _settings.FadeAfterSeconds);
                // Bring half-faded strokes back to full strength while pinned.
                foreach (var kv in _info)
                {
                    kv.Key.DrawingAttributes.Color = kv.Value.BaseColor;
                    if (now - kv.Value.Born > hold) kv.Value.Born = now - hold;
                }
                Toast("Fading paused (ink pinned)");
            }
            UpdateFadeTimer();
            ModeChanged?.Invoke();
        }

        // ---------------------------------------------------------------- keyboard (only while drawing)

        private void OnKeyDown(object sender, KeyEventArgs e)
        {
            if (!IsDrawing) return;
            bool ctrl = (Keyboard.Modifiers & ModifierKeys.Control) != 0;
            switch (e.Key)
            {
                case Key.Escape: StopDrawing(); break;
                case Key.Z: Undo(); break;
                case Key.C when !ctrl: ClearAll(); break;
                case Key.P: TogglePause(); break;
                case Key.E:
                    _eraser = !_eraser;
                    ApplyEditingMode();
                    Toast(_eraser ? "Eraser" : "Pen");
                    break;
                case Key.D1: case Key.NumPad1: SetColor(0); break;
                case Key.D2: case Key.NumPad2: SetColor(1); break;
                case Key.D3: case Key.NumPad3: SetColor(2); break;
                case Key.D4: case Key.NumPad4: SetColor(3); break;
                case Key.OemOpenBrackets: case Key.OemMinus: case Key.Subtract: SetPenWidth(_settings.PenWidth - 1); break;
                case Key.OemCloseBrackets: case Key.OemPlus: case Key.Add: SetPenWidth(_settings.PenWidth + 1); break;
                default: return;
            }
            e.Handled = true;
        }

        // ---------------------------------------------------------------- status pill

        public void Toast(string message)
        {
            _pillText.Text = message;
            _pill.Visibility = Visibility.Visible;
            _toastTimer.Stop();
            _toastTimer.Start();
        }

        private void UpdatePill()
        {
            if (_toastTimer.IsEnabled) return;
            if (!IsDrawing) { _pill.Visibility = Visibility.Collapsed; return; }

            string fade = IsPaused ? "pinned" :
                _settings.FadeAfterSeconds <= 0 ? "no fading" : $"fades after {_settings.FadeAfterSeconds}s";
            string tool = _eraser ? "Eraser" : Palette[Math.Max(0, Math.Min(Palette.Length - 1, _settings.ColorIndex))].Name;
            string share = CaptureHidden ? " · hidden from share" : "";
            _pillText.Text = $"✏  {tool} · {fade}{share}   |   1-4 colour · E eraser · Z undo · C clear · P pin · Esc done";
            _pill.Visibility = Visibility.Visible;
        }

        public void RefreshStatus() => UpdatePill();
    }
}
