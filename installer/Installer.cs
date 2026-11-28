// Single-file, offline Windows installer. Uses only Windows' .NET Framework.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Security.Principal;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("Safari Golden Gate Installer")]
[assembly: AssemblyProduct("Safari Golden Gate")]
[assembly: AssemblyDescription("Instalador offline do tema Safari Golden Gate para Firefox")]
[assembly: AssemblyVersion("1.1.0.0")]
[assembly: System.Runtime.Versioning.TargetFramework(".NETFramework,Version=v4.6.2")]

namespace SafariGoldenGate {
    public sealed class Profile {
        public string Name, Folder;
        public bool Recommended;
        public override string ToString() { return Name + (Recommended ? " (padrão do Firefox)" : ""); }
    }

    public static class Discovery {
        public static string ProfilesIni {
            get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Mozilla", "Firefox", "profiles.ini"); }
        }
        public static List<Profile> Profiles(string iniFile) {
            var result = new List<Profile>();
            if (!File.Exists(iniFile)) return result;
            var sections = new List<KeyValuePair<string, Dictionary<string, string>>>();
            Dictionary<string, string> current = null;
            foreach (string raw in File.ReadAllLines(iniFile)) {
                string line = raw.Trim();
                if (line.StartsWith("[") && line.EndsWith("]")) {
                    current = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                    sections.Add(new KeyValuePair<string, Dictionary<string, string>>(line.Substring(1, line.Length - 2), current));
                } else if (current != null && !line.StartsWith(";") && !line.StartsWith("#")) {
                    int equals = line.IndexOf('=');
                    if (equals > 0) current[line.Substring(0, equals).Trim()] = line.Substring(equals + 1).Trim();
                }
            }
            var preferred = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var section in sections.Where(s => s.Key.StartsWith("Install", StringComparison.OrdinalIgnoreCase))) {
                string value;
                if (section.Value.TryGetValue("Default", out value)) {
                    try { preferred.Add(Path.GetFullPath(Path.Combine(Path.GetDirectoryName(iniFile), value.Replace('/', Path.DirectorySeparatorChar)))); } catch (ArgumentException) { }
                }
            }
            foreach (var section in sections.Where(s => Regex.IsMatch(s.Key, @"^Profile\d+$", RegexOptions.IgnoreCase))) {
                string value, relative;
                if (!section.Value.TryGetValue("Path", out value)) continue;
                string folder;
                try {
                    bool isRelative = section.Value.TryGetValue("IsRelative", out relative) && relative == "1";
                    if (!isRelative && !Path.IsPathRooted(value)) continue;
                    folder = Path.GetFullPath(isRelative ? Path.Combine(Path.GetDirectoryName(iniFile), value.Replace('/', Path.DirectorySeparatorChar)) : value);
                } catch (ArgumentException) { continue; }
                if (!Directory.Exists(Engine.FileSystemPath(folder)) || result.Any(p => SamePath(p.Folder, folder))) continue;
                string name, defaultFlag;
                result.Add(new Profile {
                    Folder = folder,
                    Name = section.Value.TryGetValue("Name", out name) ? name : Path.GetFileName(folder),
                    Recommended = preferred.Count > 0 ? preferred.Contains(folder) : section.Value.TryGetValue("Default", out defaultFlag) && defaultFlag == "1"
                });
            }
            return result.OrderByDescending(p => p.Recommended).ThenBy(p => p.Name).ToList();
        }
        public static bool SamePath(string a, string b) {
            return String.Equals(Path.GetFullPath(Engine.DisplayPath(a)).TrimEnd(Path.DirectorySeparatorChar), Path.GetFullPath(Engine.DisplayPath(b)).TrimEnd(Path.DirectorySeparatorChar), StringComparison.OrdinalIgnoreCase);
        }
        public static string Firefox() {
            var candidates = new List<string>();
            foreach (string hive in new[] { "HKEY_CURRENT_USER", "HKEY_LOCAL_MACHINE" }) {
                try {
                    var value = Registry.GetValue(hive + @"\Software\Microsoft\Windows\CurrentVersion\App Paths\firefox.exe", "", null) as string;
                    if (!String.IsNullOrWhiteSpace(value)) candidates.Add(value.Trim('"'));
                } catch (System.Security.SecurityException) { }
            }
            foreach (var folder in new[] { Environment.SpecialFolder.ProgramFiles, Environment.SpecialFolder.ProgramFilesX86 })
                candidates.Add(Path.Combine(Environment.GetFolderPath(folder), "Mozilla Firefox", "firefox.exe"));
            return candidates.Where(File.Exists).Select(Path.GetDirectoryName).FirstOrDefault() ?? "";
        }
    }

    public static class Engine {
        const string Begin = "// BEGIN SAFARI GOLDEN GATE";
        const string End = "// END SAFARI GOLDEN GATE";
        const string ResourceName = "GoldenGate.Payload.zip";
        public static string DisplayPath(string value) {
            if (value.StartsWith(@"\\?\UNC\", StringComparison.OrdinalIgnoreCase)) return @"\\" + value.Substring(8);
            return value.StartsWith(@"\\?\", StringComparison.Ordinal) ? value.Substring(4) : value;
        }
        public static string FileSystemPath(string value) {
            string full = Path.GetFullPath(value);
            if (full.StartsWith(@"\\?\", StringComparison.Ordinal)) return full;
            return full.StartsWith(@"\\", StringComparison.Ordinal) ? @"\\?\UNC\" + full.Substring(2) : @"\\?\" + full;
        }
#if INSTALLER_TESTS
        public static Action<string> Checkpoint;
        public static bool IgnoreRunningFirefoxForTests;
#endif
        static void Point(string name) {
#if INSTALLER_TESTS
            if (Checkpoint != null) Checkpoint(name);
#endif
        }
        public static bool FirefoxRunning() {
#if INSTALLER_TESTS
            if (IgnoreRunningFirefoxForTests) return false;
#endif
            return Process.GetProcessesByName("firefox").Length != 0;
        }
        public static byte[] PayloadFile(string name) {
            using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(ResourceName)) {
                if (stream == null) throw new InvalidOperationException("Pacote do tema não encontrado no executável.");
                using (var archive = new ZipArchive(stream, ZipArchiveMode.Read)) {
                    var entry = archive.GetEntry(name);
                    if (entry == null) throw new InvalidDataException("Arquivo ausente no pacote: " + name);
                    using (var input = entry.Open()) using (var output = new MemoryStream()) { input.CopyTo(output); return output.ToArray(); }
                }
            }
        }
        public static string MergePreferences(string existing, string settings) {
            bool hasBegin = existing.Contains(Begin), hasEnd = existing.Contains(End);
            var block = new Regex(@"(?m)^// BEGIN SAFARI GOLDEN GATE\r?\n[\s\S]*?^// END SAFARI GOLDEN GATE[^\r\n]*(?:\r?\n)?");
            if (hasBegin != hasEnd || (hasBegin && (block.Matches(existing).Count != 1 || existing.Split(new[] { Begin }, StringSplitOptions.None).Length != 2 || existing.Split(new[] { End }, StringSplitOptions.None).Length != 2)))
                throw new InvalidDataException("O user.js contém um bloco Golden Gate incompleto ou repetido. Nenhum arquivo foi alterado; revise esse bloco antes de instalar.");
            string newline = existing.Length == 0 || existing.Contains("\r\n") ? "\r\n" : "\n";
            string content = block.Replace(existing, "").TrimEnd();
            settings = settings.Trim().Replace("\r\n", "\n").Replace("\n", newline);
            return (content.Length == 0 ? "" : content + newline + newline) + Begin + newline + settings + newline + End + newline;
        }
        static string ReadPreferences(string file) {
            if (!File.Exists(file)) return "";
            using (var reader = new StreamReader(file, new UTF8Encoding(false, true), true)) return reader.ReadToEnd();
        }
        public static void CheckNoLinks(string target) {
            string cursor = FileSystemPath(target);
            while (!String.IsNullOrEmpty(cursor)) {
                if ((File.Exists(cursor) || Directory.Exists(cursor)) && (File.GetAttributes(cursor) & FileAttributes.ReparsePoint) != 0)
                    throw new IOException("Por segurança, o instalador não altera links ou junções: " + cursor);
                cursor = Path.GetDirectoryName(cursor);
            }
        }
        static void CheckTree(string folder) {
            CheckNoLinks(folder);
            if (!Directory.Exists(folder)) return;
            foreach (string file in Directory.GetFiles(folder)) CheckNoLinks(file);
            foreach (string child in Directory.GetDirectories(folder)) CheckTree(child);
        }
        public static void Validate(string profile, string firefox, string ini) {
            if (!Discovery.Profiles(ini).Any(p => Discovery.SamePath(p.Folder, profile))) throw new IOException("O perfil escolhido não está registrado no Firefox deste usuário.");
            profile = FileSystemPath(profile); firefox = FileSystemPath(firefox);
            if (!File.Exists(Path.Combine(profile, "prefs.js")) && !File.Exists(Path.Combine(profile, "times.json"))) throw new IOException("Abra esse perfil do Firefox uma vez antes de instalar o tema.");
            string exe = Path.Combine(firefox, "firefox.exe");
            if (!File.Exists(exe) || !(FileVersionInfo.GetVersionInfo(exe).ProductName ?? "").ToLowerInvariant().Contains("firefox")) throw new IOException("Selecione a pasta da instalação desktop do Firefox (firefox.exe).");
            if (firefox.IndexOf("WindowsApps", StringComparison.OrdinalIgnoreCase) >= 0) throw new IOException("A versão da Microsoft Store não é suportada por este instalador. Use a versão desktop do Firefox.");
            CheckNoLinks(profile); CheckNoLinks(firefox); CheckNoLinks(ini);
            CheckTree(Path.Combine(profile, "chrome"));
            CheckNoLinks(Path.Combine(profile, "user.js"));
            CheckNoLinks(Path.Combine(profile, "golden-gate-backups"));
            foreach (string file in new[] { Path.Combine(firefox, "firefox.cfg"), Path.Combine(firefox, "defaults", "pref", "autoconfig.js") }) {
                CheckNoLinks(file);
                if (File.Exists(file) && !File.ReadAllText(file).Contains("Safari Golden Gate")) throw new IOException("Existe um AutoConfig de outro aplicativo em " + file + ". A instalação foi interrompida para não sobrescrevê-lo.");
                if (Directory.Exists(file)) throw new IOException("Existe uma pasta no lugar do arquivo esperado: " + file);
            }
            string prefFolder = Path.Combine(firefox, "defaults", "pref");
            CheckNoLinks(prefFolder);
            if (!Directory.Exists(prefFolder)) throw new IOException("A instalação do Firefox não contém a pasta defaults/pref.");
            if (Directory.Exists(Path.Combine(profile, "user.js")) || File.Exists(Path.Combine(profile, "chrome"))) throw new IOException("A estrutura do perfil não é compatível com a instalação automática.");
            // Detect conflicting AutoConfig loaders, including differently named ones.
            foreach (string js in Directory.GetFiles(prefFolder, "*.js")) {
                string text = File.ReadAllText(js);
                if (text.Contains("general.config.filename") && !text.Contains("Safari Golden Gate")) throw new IOException("Outro carregador AutoConfig está ativo: " + js + ". Faça a instalação manual para preservar essa configuração.");
            }
        }
        public static string SafeEntryPath(string destination, string entry) {
            if (String.IsNullOrEmpty(entry) || entry.Contains(":") || entry.StartsWith("/") || entry.StartsWith("\\")) throw new InvalidDataException("Caminho inválido no pacote.");
            string root = Path.GetFullPath(destination).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
            string file = Path.GetFullPath(Path.Combine(root, entry.Replace('/', Path.DirectorySeparatorChar)));
            if (!file.StartsWith(root, StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException("Caminho externo ao pacote.");
            return file;
        }
        public static readonly string[] FontFaces = { "Light", "LightItalic", "Semibold", "SemiboldItalic", "Bold", "BoldItalic", "Heavy", "HeavyItalic" };
        public static string BundledFontCss() {
            var css = new StringBuilder("/* Profile-local SF Pro supplied with the optional installer component. */\r\n");
            foreach (string face in FontFaces) {
                string weight = face.StartsWith("Light") ? "100 500" : face.StartsWith("Semibold") ? "600 650" : face.StartsWith("Bold") ? "700" : "800 900";
                string style = face.EndsWith("Italic") ? "italic" : "normal";
                css.Append("@font-face { font-family: \"Golden Gate SF Pro\"; src: url(\"fonts/SF-Pro-Text-" + face + ".otf\") format(\"opentype\"); font-weight: " + weight + "; font-style: " + style + "; font-display: swap; }\r\n");
            }
            return css.ToString();
        }
        static void Extract(string destination, bool installSfPro) {
            using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(ResourceName))
            using (var archive = new ZipArchive(stream, ZipArchiveMode.Read)) {
                var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                foreach (var entry in archive.Entries) {
                    string name = entry.FullName;
                    if (name.StartsWith("optional-fonts/", StringComparison.Ordinal)) {
                        if (!installSfPro) continue;
                        name = "chrome/golden-gate/content/fonts/" + name.Substring("optional-fonts/".Length);
                    }
                    string file = SafeEntryPath(destination, name);
                    if (!names.Add(file)) throw new InvalidDataException("Arquivo duplicado no pacote.");
                    if (String.IsNullOrEmpty(entry.Name)) { Directory.CreateDirectory(file); continue; }
                    Directory.CreateDirectory(Path.GetDirectoryName(file));
                    using (var input = entry.Open()) using (var output = new FileStream(file, FileMode.CreateNew)) input.CopyTo(output);
                }
            }
        }
        static void WriteAtomic(string target, byte[] content) {
            CheckNoLinks(target);
            string temp = target + ".golden-gate-" + Guid.NewGuid().ToString("N");
            try {
                File.WriteAllBytes(temp, content);
                if (File.Exists(target)) File.Replace(temp, target, null); else File.Move(temp, target);
            } finally { if (File.Exists(temp)) File.Delete(temp); }
        }
        public static string Install(string profile, string firefox, string ini, bool installSfPro = false) {
            using (var mutex = new Mutex(false, @"Local\SafariGoldenGate.Installer")) {
                bool acquired;
                try { acquired = mutex.WaitOne(0); } catch (AbandonedMutexException) { acquired = true; }
                if (!acquired) throw new IOException("Outra instalação do Golden Gate já está em andamento.");
                try { return InstallCore(profile, firefox, ini, installSfPro); } finally { mutex.ReleaseMutex(); }
            }
        }
        static string InstallCore(string profile, string firefox, string ini, bool installSfPro) {
            profile = Path.GetFullPath(profile); firefox = Path.GetFullPath(firefox);
            Validate(profile, firefox, ini);
            profile = FileSystemPath(profile); firefox = FileSystemPath(firefox);
            if (FirefoxRunning()) throw new IOException("Feche todas as janelas e processos do Firefox e tente novamente. O instalador não fecha o navegador à força.");
            var files = new[] { Path.Combine(profile, "user.js"), Path.Combine(firefox, "firefox.cfg"), Path.Combine(firefox, "defaults", "pref", "autoconfig.js") };
            byte[] prefs = new UTF8Encoding(false).GetBytes(MergePreferences(ReadPreferences(files[0]), Encoding.UTF8.GetString(PayloadFile("configuration/user.js"))));
            byte[][] replacement = { prefs, PayloadFile("configuration/firefox.cfg"), PayloadFile("configuration/autoconfig.js") };
            string backup = Path.Combine(profile, "golden-gate-backups", DateTime.Now.ToString("yyyyMMdd-HHmmss") + "-" + Guid.NewGuid().ToString("N").Substring(0, 8));
            string stage = Path.Combine(profile, ".golden-gate-stage-" + Guid.NewGuid().ToString("N"));
            string chrome = Path.Combine(profile, "chrome");
            bool oldChrome = Directory.Exists(chrome), movedOld = false, movedNew = false;
            var changed = new List<int>();
            var existed = files.Select(File.Exists).ToArray();
            Directory.CreateDirectory(backup);
            try {
                for (int i = 0; i < files.Length; i++) if (existed[i]) File.Copy(files[i], Path.Combine(backup, i + ".original"));
                File.WriteAllText(Path.Combine(backup, "RESTORE.txt"), "Safari Golden Gate — backup anterior à instalação\r\n\r\n" +
                    "chrome/ = pasta chrome anterior, se existia.\r\n" +
                    String.Join("\r\n", files.Select((f, i) => i + ".original -> " + DisplayPath(f) + (existed[i] ? "" : " (não existia; remova apenas a versão instalada pelo tema para desfazer)"))) +
                    "\r\n\r\nFeche o Firefox antes de restaurar. O AutoConfig é compartilhado entre perfis; preserve-o se outro perfil ainda usa o tema.\r\n", new UTF8Encoding(false));
                Directory.CreateDirectory(stage); Extract(stage, installSfPro);
                string contentFolder = Path.Combine(stage,"chrome","golden-gate","content");
                if (installSfPro) {
                    foreach (string face in FontFaces) {
                        string fontFile = Path.Combine(contentFolder,"fonts","SF-Pro-Text-" + face + ".otf");
                        using (var input = File.OpenRead(fontFile)) {
                            byte[] signature = new byte[4];
                            if (input.Read(signature,0,4) != 4 || Encoding.ASCII.GetString(signature) != "OTTO") throw new InvalidDataException("Fonte OpenType inválida: " + face);
                        }
                    }
                    File.WriteAllText(Path.Combine(contentFolder,"sf-pro-faces.css"),BundledFontCss(),new UTF8Encoding(false));
                }
                File.WriteAllText(Path.Combine(contentFolder,"installation.js"),
                    "this.GoldenGateInstallation = Object.freeze({ revision: \"" + Guid.NewGuid().ToString("N") + "\", sfPro: " + (installSfPro ? "true" : "false") + " });\r\n",new UTF8Encoding(false));
                if (!File.Exists(Path.Combine(stage, "chrome", "userChrome.css")) || !File.Exists(Path.Combine(stage, "chrome", "golden-gate", "chrome.manifest"))) throw new InvalidDataException("O pacote do tema está incompleto.");
                CheckTree(stage); Point("staged");
                if (FirefoxRunning()) throw new IOException("O Firefox foi aberto durante a instalação. Feche-o e tente novamente.");
                if (oldChrome) { Directory.Move(chrome, Path.Combine(backup, "chrome")); movedOld = true; }
                Directory.Move(Path.Combine(stage, "chrome"), chrome); movedNew = true;
                Point("chrome-installed");
                for (int i = 0; i < files.Length; i++) {
                    Point("before-file-" + i);
                    WriteAtomic(files[i], replacement[i]); changed.Add(i);
                }
                File.WriteAllText(Path.Combine(backup, "SUCCESS.txt"), "Instalação concluída em " + DateTime.Now.ToString("O"), new UTF8Encoding(false));
                return backup;
            } catch (Exception installError) {
                try {
                    foreach (int i in changed.AsEnumerable().Reverse()) {
                        if (existed[i]) WriteAtomic(files[i], File.ReadAllBytes(Path.Combine(backup, i + ".original")));
                        else if (File.Exists(files[i])) File.Delete(files[i]);
                    }
                    if (movedNew && Directory.Exists(chrome)) {
                        // Quarantine the newly installed theme; never recursively delete an old theme.
                        Directory.Move(chrome, Path.Combine(backup, "failed-new-chrome"));
                    }
                    if (movedOld) Directory.Move(Path.Combine(backup, "chrome"), chrome);
                } catch (Exception restoreError) {
                    throw new IOException("A instalação falhou e a recuperação automática não foi concluída. Seus arquivos anteriores estão em " + backup + ". Erro de recuperação: " + restoreError.Message, installError);
                }
                throw new IOException("A instalação não foi concluída. As alterações aplicadas foram desfeitas. Backup: " + backup + "\r\n\r\n" + installError.Message, installError);
            } finally {
                // This exact fresh GUID directory contains only extracted installer-owned files.
                if (Directory.Exists(stage)) { try { Directory.Delete(stage, true); } catch (IOException) { } catch (UnauthorizedAccessException) { } }
            }
        }
    }

    public static class Branding {
        public static Image Logo() {
            using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("GoldenGate.Logo.png"))
            using (var image = Image.FromStream(stream)) return new Bitmap(image);
        }
        public static Icon AppIcon() {
            using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("GoldenGate.Icon.ico"))
            using (var icon = new Icon(stream)) return (Icon)icon.Clone();
        }
        public static PictureBox LogoBox(Rectangle bounds) {
            var box = new PictureBox { Image = Logo(), SizeMode = PictureBoxSizeMode.Zoom, Bounds = bounds, TabStop = false, AccessibleName = "Logo Golden Gate" };
            box.Disposed += delegate { box.Image.Dispose(); };
            return box;
        }
        public static string FontFamily() {
            using (var installed = new System.Drawing.Text.InstalledFontCollection()) {
                foreach (string preferred in new[] { "SF Pro Display", "SF Pro Text", "Segoe UI" })
                    if (installed.Families.Any(f => f.Name == preferred)) return preferred;
            }
            return "Segoe UI";
        }
    }

    public sealed class ContinueButton : Button {
        bool hovered;
        public ContinueButton() {
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer, true);
            FlatStyle = FlatStyle.Flat; FlatAppearance.BorderSize = 0;
            BackColor = Color.FromArgb(247,247,249); ForeColor = Color.White;
            Cursor = Cursors.Hand;
        }
        protected override void OnMouseEnter(EventArgs e) { hovered = true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { hovered = false; Invalidate(); base.OnMouseLeave(e); }
        protected override void OnPaint(PaintEventArgs e) {
            e.Graphics.Clear(BackColor); e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            var bounds = new Rectangle(1,1,Width-3,Height-3);
            using (var path = new GraphicsPath()) {
                const int corner = 20;
                path.AddArc(bounds.Left,bounds.Top,corner,corner,180,90);
                path.AddArc(bounds.Right-corner,bounds.Top,corner,corner,270,90);
                path.AddArc(bounds.Right-corner,bounds.Bottom-corner,corner,corner,0,90);
                path.AddArc(bounds.Left,bounds.Bottom-corner,corner,corner,90,90); path.CloseFigure();
                using (var fill = new SolidBrush(hovered ? Color.FromArgb(0,108,230) : Color.FromArgb(0,122,255))) e.Graphics.FillPath(fill,path);
            }
            TextRenderer.DrawText(e.Graphics,Text,Font,ClientRectangle,ForeColor,TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter);
            if (Focused && ShowFocusCues) ControlPaint.DrawFocusRectangle(e.Graphics,new Rectangle(7,7,Width-14,Height-14),ForeColor,Color.FromArgb(0,122,255));
        }
    }

    public sealed class WelcomeForm : Form {
        public WelcomeForm() {
            Text = "Firefox Golden Gate"; Icon = Branding.AppIcon();
            ClientSize = new Size(568,412); AutoScaleMode = AutoScaleMode.Dpi;
            FormBorderStyle = FormBorderStyle.FixedDialog; MaximizeBox = false; MinimizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Color.FromArgb(247,247,249);
            Font = new Font(Branding.FontFamily(),10F);
            Controls.Add(Branding.LogoBox(new Rectangle(204,42,160,160)));
            Controls.Add(new Label { Text = "Firefox Golden Gate", Font = new Font(Branding.FontFamily(),26F,FontStyle.Regular), ForeColor = Color.FromArgb(28,28,30), TextAlign = ContentAlignment.MiddleCenter, Bounds = new Rectangle(20,218,528,58) });
            var next = new ContinueButton { Text = "Continuar", Font = new Font(Branding.FontFamily(),11F,FontStyle.Regular), Bounds = new Rectangle(204,310,160,42) };
            next.Click += delegate { DialogResult = DialogResult.OK; Close(); };
            Controls.Add(next); AcceptButton = next;
        }
    }

    public sealed class InstallerForm : Form {
        readonly string ini;
        readonly ComboBox profiles = new ComboBox();
        readonly Label profilePath = new Label();
        readonly TextBox firefoxPath = new TextBox();
        readonly Label notice = new Label();
        readonly Button install = new Button();
        readonly Button browse = new Button();
        readonly Button cancel = new Button();
        readonly CheckBox installFont = new CheckBox();
        bool busy;

        public InstallerForm() : this(Discovery.ProfilesIni, Discovery.Firefox()) { }
        public InstallerForm(string profilesFile, string firefoxFolder) {
            ini = profilesFile;
            Text = "Safari Golden Gate";
            Icon = Branding.AppIcon();
            ClientSize = new Size(568, 476);
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false; MinimizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            AutoScaleMode = AutoScaleMode.Dpi;
            BackColor = Color.White;
            Font = new Font("Segoe UI", 9F);
            Controls.Add(Branding.LogoBox(new Rectangle(30,30,56,56)));
            Controls.Add(new Label { Text = "Safari Golden Gate", Font = new Font("Segoe UI", 22F, FontStyle.Bold), Location = new Point(100, 22), Size = new Size(438, 48) });
            Controls.Add(new Label { Text = "Um novo visual para o seu Firefox. Instalação offline.", ForeColor = Color.FromArgb(80, 80, 85), Location = new Point(102, 76), Size = new Size(436, 24) });
            Controls.Add(new Label { Text = "Perfil do Firefox", Location = new Point(30, 120), AutoSize = true });
            profiles.DropDownStyle = ComboBoxStyle.DropDownList;
            profiles.SetBounds(30, 145, 508, 28);
            profilePath.SetBounds(30, 178, 508, 35);
            profilePath.AutoEllipsis = true; profilePath.ForeColor = Color.DimGray;
            profiles.SelectedIndexChanged += delegate { var p = profiles.SelectedItem as Profile; profilePath.Text = p == null ? "" : p.Folder; };
            Controls.Add(profiles); Controls.Add(profilePath);
            Controls.Add(new Label { Text = "Instalação do Firefox", Location = new Point(30, 222), AutoSize = true });
            firefoxPath.ReadOnly = true; firefoxPath.Text = firefoxFolder; firefoxPath.SetBounds(30, 247, 418, 26);
            browse.Text = "Alterar…"; browse.SetBounds(456, 244, 82, 29);
            browse.Click += delegate {
                using (var dialog = new OpenFileDialog { Filter = "Firefox (firefox.exe)|firefox.exe", Title = "Selecione o Firefox instalado" }) {
                    if (dialog.ShowDialog(this) == DialogResult.OK) { firefoxPath.Text = Path.GetDirectoryName(dialog.FileName); RefreshReady(); }
                }
            };
            Controls.Add(firefoxPath); Controls.Add(browse);
            installFont.Text = "Instalar SF Pro (somente neste perfil)";
            installFont.Checked = true; installFont.SetBounds(30,288,410,26); Controls.Add(installFont);
            var fontLicense = new LinkLabel { Text = "Licença", AutoSize = true, Location = new Point(482,294) };
            fontLicense.LinkClicked += delegate { ShowFontLicense(); }; Controls.Add(fontLicense);
            Controls.Add(new Label { Text = "Desmarque para manter a fonte original. Não altera fontes do Windows.", ForeColor = Color.DimGray, Bounds = new Rectangle(30,318,508,22) });
            notice.Text = "Instala o tema e suas configurações, com backup das personalizações anteriores. Favoritos, senhas e histórico não serão alterados.";
            notice.ForeColor = Color.FromArgb(80, 80, 85); notice.SetBounds(30, 352, 508, 47); Controls.Add(notice);
            var license = new LinkLabel { Text = "Licença MIT", AutoSize = true, Location = new Point(30, 428) };
            license.LinkClicked += delegate { ShowLicense(); }; Controls.Add(license);
            cancel.Text = "Cancelar"; cancel.SetBounds(298, 417, 112, 36); cancel.Click += delegate { Close(); }; Controls.Add(cancel);
            install.Text = "Instalar"; install.SetBounds(422, 417, 116, 36);
            install.FlatStyle = FlatStyle.Flat; install.FlatAppearance.BorderSize = 0;
            install.BackColor = Color.FromArgb(0, 122, 255); install.ForeColor = Color.White;
            install.Click += async delegate { await BeginInstall(); }; Controls.Add(install);
            AcceptButton = install; CancelButton = cancel;
            foreach (var profile in Discovery.Profiles(ini)) profiles.Items.Add(profile);
            if (profiles.Items.Count > 0) profiles.SelectedIndex = 0;
            else profilePath.Text = "Abra o Firefox uma vez para criar um perfil e depois reabra este instalador.";
            RefreshReady();
            FormClosing += delegate(object sender, FormClosingEventArgs e) { if (busy) e.Cancel = true; };
        }
        void RefreshReady() { install.Enabled = !busy && profiles.SelectedItem != null && File.Exists(Path.Combine(firefoxPath.Text, "firefox.exe")); }
        void ShowLicense() {
            using (var dialog = new Form { Text = "Licença — Safari Golden Gate", Width = 620, Height = 440, StartPosition = FormStartPosition.CenterParent }) {
                dialog.Controls.Add(new TextBox { Multiline = true, ReadOnly = true, ScrollBars = ScrollBars.Vertical, Dock = DockStyle.Fill, Font = new Font("Segoe UI", 10F), Text = Encoding.UTF8.GetString(Engine.PayloadFile("LICENSE")) });
                dialog.ShowDialog(this);
            }
        }
        void ShowFontLicense() {
            using (var dialog = new Form { Text = "Licença SF Pro — Apple", Width = 680, Height = 500, StartPosition = FormStartPosition.CenterParent }) {
                var license = new RichTextBox { ReadOnly = true, Dock = DockStyle.Fill, DetectUrls = false, BackColor = Color.White };
                license.Rtf = Encoding.UTF8.GetString(Engine.PayloadFile("optional-fonts/SF-Pro-License.rtf"));
                dialog.Controls.Add(license); dialog.ShowDialog(this);
            }
        }
        async Task BeginInstall() {
            var profile = profiles.SelectedItem as Profile;
            if (profile == null) return;
            try {
                Engine.Validate(profile.Folder, firefoxPath.Text, ini);
                while (Engine.FirefoxRunning()) {
                    if (MessageBox.Show(this, "Salve seu trabalho e feche o Firefox antes de continuar.\r\n\r\nDepois de fechar todas as janelas, clique em Tentar novamente.", Text, MessageBoxButtons.RetryCancel, MessageBoxIcon.Information, MessageBoxDefaultButton.Button2) != DialogResult.Retry) return;
                }
                bool useFont = installFont.Checked;
                busy = true; install.Enabled = false; profiles.Enabled = false; browse.Enabled = false; cancel.Enabled = false; installFont.Enabled = false;
                notice.Text = "Instalando… Aguarde. O Windows poderá pedir permissão de administrador.";
                if (Program.IsAdministrator()) {
                    string target = firefoxPath.Text;
                    string backup = await Task.Run(() => Engine.Install(profile.Folder, target, ini, useFont));
                    Program.Success(backup); busy = false; Close();
                } else {
                    string arguments = "--apply " + Program.Encode(profile.Folder) + " " + Program.Encode(firefoxPath.Text) + " " + Program.Encode(ini) + " " + (useFont ? "sf-pro" : "system");
                    var start = new ProcessStartInfo(Application.ExecutablePath, arguments) { UseShellExecute = true, Verb = "runas" };
                    int exit = await Task.Run(() => { using (var child = Process.Start(start)) { child.WaitForExit(); return child.ExitCode; } });
                    busy = false;
                    if (exit == 0) Close();
                    else notice.Text = "A instalação não foi concluída. Nenhum dado pessoal foi removido.";
                }
            } catch (System.ComponentModel.Win32Exception error) {
                busy = false;
                notice.Text = "Instalação não iniciada. Você pode tentar novamente quando quiser.";
                MessageBox.Show(this, error.NativeErrorCode == 1223 ? "A permissão de administrador foi cancelada. Nada foi instalado." : error.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Information);
            } catch (Exception error) {
                busy = false; notice.Text = "Não foi possível concluir. Confira a mensagem antes de tentar novamente.";
                MessageBox.Show(this, error.Message, "Não foi possível instalar", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            } finally {
                busy = false;
                if (!IsDisposed) { profiles.Enabled = true; browse.Enabled = true; cancel.Enabled = true; installFont.Enabled = true; RefreshReady(); }
            }
        }
    }

    static class Program {
        public static bool IsAdministrator() { return new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator); }
        public static string Encode(string value) { return Convert.ToBase64String(Encoding.UTF8.GetBytes(value)); }
        static string Decode(string value) { return Encoding.UTF8.GetString(Convert.FromBase64String(value)); }
        public static void Success(string backup) {
            MessageBox.Show("Safari Golden Gate foi instalado!\r\n\r\nAbra o Firefox para usar o tema. Suas preferências ficam em:\r\nMenu do Firefox > Safari Golden Gate.\r\n\r\nBackup das personalizações anteriores:\r\n" + Engine.DisplayPath(backup), "Instalação concluída", MessageBoxButtons.OK, MessageBoxIcon.Information);
        }
        [STAThread]
        static int Main(string[] args) {
            AppContext.SetSwitch("Switch.System.IO.UseLegacyPathHandling", false);
            AppContext.SetSwitch("Switch.System.IO.BlockLongPaths", false);
            Application.EnableVisualStyles(); Application.SetCompatibleTextRenderingDefault(false);
            try {
                if (args.Length != 0) {
                    if (args.Length != 5 || args[0] != "--apply" || (args[4] != "sf-pro" && args[4] != "system") || !IsAdministrator()) throw new IOException("Abra o instalador normalmente para escolher seu perfil.");
                    // The original user's paths survive UAC, including alternate-admin credentials.
                    string backup = Engine.Install(Decode(args[1]), Decode(args[2]), Decode(args[3]), args[4] == "sf-pro");
                    Success(backup); return 0;
                }
                using (var welcome = new WelcomeForm()) {
                    if (welcome.ShowDialog() != DialogResult.OK) return 0;
                }
                Application.Run(new InstallerForm()); return 0;
            } catch (Exception error) {
                MessageBox.Show(error.Message, "Não foi possível instalar Safari Golden Gate", MessageBoxButtons.OK, MessageBoxIcon.Error); return 2;
            }
        }
    }
}
