using System;
using System.IO;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Imaging;

internal static class Artwork
{
    private static Color Hex(string hex) { return (Color)ColorConverter.ConvertFromString(hex); }

    private static SolidColorBrush Solid(string hex)
    {
        var b = new SolidColorBrush(Hex(hex));
        b.Freeze();
        return b;
    }

    internal static DrawingImage Mark()
    {
        var g = new DrawingGroup();
        using (var dc = g.Open())
        {
            // Deep luminous indigo-to-violet gradient badge with top specular rim.
            var fill = new LinearGradientBrush();
            fill.StartPoint = new Point(0.08, 0.04);
            fill.EndPoint = new Point(0.92, 0.96);
            fill.GradientStops.Add(new GradientStop(Hex("#7C7BFF"), 0.0));
            fill.GradientStops.Add(new GradientStop(Hex("#544BE8"), 0.52));
            fill.GradientStops.Add(new GradientStop(Hex("#3528BD"), 1.0));
            fill.Freeze();
            dc.DrawRoundedRectangle(fill, null, new Rect(0, 0, 58, 58), 16, 16);

            // Subtle upper ambient glow inside the badge.
            var sheen = new RadialGradientBrush(Hex("#48FFFFFF"), Hex("#00FFFFFF"));
            sheen.Center = new Point(0.28, 0.18);
            sheen.GradientOrigin = new Point(0.28, 0.18);
            sheen.RadiusX = 0.65;
            sheen.RadiusY = 0.55;
            sheen.Freeze();
            dc.DrawRoundedRectangle(sheen, null, new Rect(0, 0, 58, 58), 16, 16);

            // Hairline inner specular border.
            var rim = new LinearGradientBrush(Hex("#58FFFFFF"), Hex("#14FFFFFF"), 90);
            rim.Freeze();
            dc.DrawRoundedRectangle(null, new Pen(rim, 1.15), new Rect(0.8, 0.8, 56.4, 56.4), 15.2, 15.2);

            // Subtle chart guide baseline.
            var trackPen = new Pen(Solid("#78FFFFFF"), 2.2) { StartLineCap = PenLineCap.Round, EndLineCap = PenLineCap.Round };
            trackPen.Freeze();
            dc.DrawLine(trackPen, new Point(12, 42), new Point(46, 42));

            // Soft glow behind waveform curve.
            var glowPen = new Pen(Solid("#4272F5FF"), 6.4) { StartLineCap = PenLineCap.Round, EndLineCap = PenLineCap.Round };
            glowPen.Freeze();
            Geometry wave = Geometry.Parse("M11,32 C20,7 29,47 46,16");
            dc.DrawGeometry(null, glowPen, wave);

            // Crisp primary interactive curve.
            var curvePen = new Pen(Brushes.White, 3.2) { StartLineCap = PenLineCap.Round, EndLineCap = PenLineCap.Round };
            curvePen.Freeze();
            dc.DrawGeometry(null, curvePen, wave);

            // Interactive slider handle & glowing terminal point.
            dc.DrawEllipse(Solid("#3672FFF0"), null, new Point(25, 42), 6.2, 6.2);
            dc.DrawEllipse(Solid("#6DFFE8"), null, new Point(25, 42), 3.6, 3.6);
            dc.DrawEllipse(Solid("#44FFFFFF"), null, new Point(46, 16), 6.0, 6.0);
            dc.DrawEllipse(Brushes.White, null, new Point(46, 16), 3.3, 3.3);
        }
        g.Freeze();
        var image = new DrawingImage(g);
        image.Freeze();
        return image;
    }

    internal static void DrawWaves(Canvas canvas, bool dark)
    {
        canvas.Children.Clear();
        double width = canvas.Width > 0 ? canvas.Width : 760;
        double height = canvas.Height > 0 ? canvas.Height : 148;

        // One cached vector drawing: subtle precision dot matrix + layered silk ribbons + luminous nodes.
        var field = new DrawingGroup();
        using (var context = field.Open())
        {
            // Ambient aurora radial washes on the right side.
            var aurora1 = new RadialGradientBrush(
                Hex(dark ? "#346C63FF" : "#225D58F5"),
                Hex(dark ? "#006C63FF" : "#005D58F5"));
            aurora1.Center = new Point(0.80, 0.36);
            aurora1.GradientOrigin = new Point(0.80, 0.36);
            aurora1.RadiusX = 0.42;
            aurora1.RadiusY = 0.78;
            aurora1.Freeze();
            context.DrawRectangle(aurora1, null, new Rect(0, 0, width, height));

            var aurora2 = new RadialGradientBrush(
                Hex(dark ? "#2822D3EE" : "#1C38BDF8"),
                Hex(dark ? "#0022D3EE" : "#0038BDF8"));
            aurora2.Center = new Point(0.64, 0.76);
            aurora2.GradientOrigin = new Point(0.64, 0.76);
            aurora2.RadiusX = 0.32;
            aurora2.RadiusY = 0.65;
            aurora2.Freeze();
            context.DrawRectangle(aurora2, null, new Rect(0, 0, width, height));

            // Precision coordinate micro-dot field fading gracefully from right to center.
            for (int col = 0; col < 18; col++)
            {
                double x = width - 22 - col * 20;
                double fadeX = Math.Max(0, 1.0 - col / 17.0);
                for (int row = 0; row < 7; row++)
                {
                    double y = 14 + row * 20;
                    double fadeY = 1.0 - Math.Abs(row - 3.0) / 4.2;
                    byte alpha = (byte)(fadeX * fadeY * (dark ? 54 : 38));
                    if (alpha < 6) continue;
                    var dotColor = dark ? Color.FromArgb(alpha, 168, 182, 255) : Color.FromArgb(alpha, 96, 104, 198);
                    var dotBrush = new SolidColorBrush(dotColor);
                    dotBrush.Freeze();
                    context.DrawEllipse(dotBrush, null, new Point(x, y), 1.15, 1.15);
                }
            }

            // Two sculpted generative silk flow layers.
            for (int layer = 0; layer < 2; layer++)
            {
                var color = new LinearGradientBrush();
                color.StartPoint = new Point(0, 0);
                color.EndPoint = new Point(1, 0);
                if (dark)
                {
                    color.GradientStops.Add(new GradientStop(Hex("#00606BFD"), 0.0));
                    color.GradientStops.Add(new GradientStop(Hex(layer == 0 ? "#8C7D78FF" : "#56A78BFA"), 0.42));
                    color.GradientStops.Add(new GradientStop(Hex(layer == 0 ? "#9238BDF8" : "#7860A5FA"), 0.78));
                    color.GradientStops.Add(new GradientStop(Hex("#1422D3EE"), 1.0));
                }
                else
                {
                    color.GradientStops.Add(new GradientStop(Hex("#00606BFD"), 0.0));
                    color.GradientStops.Add(new GradientStop(Hex(layer == 0 ? "#72615CF5" : "#4A8B7CF6"), 0.42));
                    color.GradientStops.Add(new GradientStop(Hex(layer == 0 ? "#782FAEE8" : "#605785FC"), 0.78));
                    color.GradientStops.Add(new GradientStop(Hex("#0C4A90F5"), 1.0));
                }
                color.Freeze();
                var pen = new Pen(color, layer == 0 ? 1.05 : 0.9);
                pen.Freeze();

                int steps = 32;
                for (int j = 0; j <= steps; j++)
                {
                    double t = j / (double)steps;
                    var curve = new StreamGeometry();
                    using (var path = curve.Open())
                    {
                        path.BeginFigure(new Point(352, 100 + 44 * t), false, false);
                        if (layer == 0)
                        {
                            path.BezierTo(new Point(474, 150 - 34 * t), new Point(512, -46 + 146 * t), new Point(614, 62 + 32 * t), true, true);
                            path.BezierTo(new Point(696, 150 - 46 * t), new Point(736, 70 - 66 * t), new Point(800, 38 + 22 * t), true, true);
                        }
                        else
                        {
                            path.BezierTo(new Point(458, 8 + 76 * t), new Point(530, 162 - 58 * t), new Point(606, 108 - 32 * t), true, true);
                            path.BezierTo(new Point(692, 40 + 18 * t), new Point(736, 48 + 102 * t), new Point(800, 128 - 54 * t), true, true);
                        }
                    }
                    curve.Freeze();
                    context.DrawGeometry(null, pen, curve);
                }
            }

            // Three delicate glowing data-point accents along the ribbons (clear of window controls).
            Point[] nodes = { new Point(544, 62), new Point(622, 84), new Point(684, 98) };
            string[] halos = dark ? new[] { "#36818CF8", "#3622D3EE", "#3634D399" } : new[] { "#2E6366F1", "#2E0EA5E9", "#2E10B981" };
            string[] cores = dark ? new[] { "#C7D2FE", "#67E8F9", "#6EE7B7" } : new[] { "#5652E8", "#0284C7", "#059669" };
            for (int k = 0; k < nodes.Length; k++)
            {
                context.DrawEllipse(Solid(halos[k]), null, nodes[k], 6.5, 6.5);
                context.DrawEllipse(Solid(cores[k]), null, nodes[k], 2.4, 2.4);
            }
        }
        field.Freeze();

        var brush = new DrawingBrush(field) {
            ViewboxUnits = BrushMappingMode.Absolute,
            Viewbox = new Rect(0, 0, width, height)
        };
        brush.Freeze();
        canvas.Children.Add(new System.Windows.Shapes.Rectangle { Width = width, Height = height, Fill = brush });
    }

    // Use local application artwork where available. Keep the executable self-contained elsewhere.
    internal static ImageSource ClientIcon(int client)
    {
        var local = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        string programs = Path.Combine(local, "AppData", "Local", "Programs");
        string file = client == 0 ? Path.Combine(programs, @"antigravity\resources\app.asar.unpacked\icon.ico")
            : client == 2 ? Path.Combine(programs, @"DeepSeek Harness\resources\icon.png") : null;
        if (file != null && File.Exists(file))
        {
            try
            {
                using (var stream = File.OpenRead(file))
                {
                    var decoder = BitmapDecoder.Create(stream, BitmapCreateOptions.PreservePixelFormat, BitmapCacheOption.OnLoad);
                    BitmapSource best = decoder.Frames[0];
                    foreach (var bitmap in decoder.Frames) if (bitmap.PixelWidth > best.PixelWidth) best = bitmap;
                    best.Freeze();
                    return best;
                }
            }
            catch (Exception ex) { System.Diagnostics.Debug.WriteLine(ex.Message); }
        }
        var drawing = new DrawingGroup();
        using (var dc = drawing.Open())
        {
            var sky = new LinearGradientBrush(Hex("#60EFFF"), Hex("#3B82F6"), 120);
            sky.Freeze();
            var pen = new Pen(sky, 3.3) { StartLineCap = PenLineCap.Round, EndLineCap = PenLineCap.Round };
            if (client == 0)
            {
                var ag = new LinearGradientBrush();
                ag.StartPoint = new Point(0, 1);
                ag.EndPoint = new Point(1, 0);
                ag.GradientStops.Add(new GradientStop(Hex("#FB923C"), 0.0));
                ag.GradientStops.Add(new GradientStop(Hex("#8B5CF6"), 0.52));
                ag.GradientStops.Add(new GradientStop(Hex("#3B82F6"), 1.0));
                ag.Freeze();
                var agPen = new Pen(ag, 3.6) { StartLineCap = PenLineCap.Round, EndLineCap = PenLineCap.Round };
                agPen.Freeze();
                dc.DrawGeometry(null, agPen, Geometry.Parse("M3,27 C9,21 10,4 16,4 S23,21 29,27"));
                dc.DrawEllipse(Solid("#60A5FA"), null, new Point(16, 17), 2.3, 2.3);
            }
            else if (client == 1)
            {
                var cx = new LinearGradientBrush(Hex("#67E8F9"), Hex("#6366F1"), 135);
                cx.Freeze();
                dc.DrawGeometry(cx, null, Geometry.Parse("M8,27 A8,8 0 0 1 6,11 A10,10 0 0 1 25,12 A7.6,7.6 0 0 1 25,27 Z"));
                var ink = new Pen(Solid("#0F172A"), 2.35) {
                    StartLineCap = PenLineCap.Round, EndLineCap = PenLineCap.Round, LineJoin = PenLineJoin.Round
                };
                ink.Freeze();
                dc.DrawGeometry(null, ink, Geometry.Parse("M10 13.5L14.5 17.8L10 22 M17.8 22H23"));
            }
            else
            {
                pen.Freeze();
                dc.DrawGeometry(null, pen, Geometry.Parse("M3 13C12 33 25 23 28 9 M4 13C10 4 17 9 22 17 M28 9L23 5 M28 9L32 4"));
            }
        }
        drawing.Freeze();
        var icon = new DrawingImage(drawing);
        icon.Freeze();
        return icon;
    }
}
