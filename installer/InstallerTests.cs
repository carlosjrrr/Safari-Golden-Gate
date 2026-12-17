// Compiled into a separate test executable, never into the distributed setup.
using System;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Text;
using SafariGoldenGate;
using System.Windows.Forms;

public static class InstallerTests {
    static int checks;
    static string root, realFirefox;
    static void Check(bool value, string message) { if (!value) throw new Exception(message); checks++; }
    static void Throws(Action action, string message) {
        try { action(); } catch (Exception) { checks++; return; }
        throw new Exception("Expected rejection: " + message);
    }
    static void Render(Form form, string file) {
        form.CreateControl(); form.PerformLayout();
        using (var image = new Bitmap(form.ClientSize.Width,form.ClientSize.Height)) {
            using (var graphics = Graphics.FromImage(image)) {
                graphics.Clear(form.BackColor);
                foreach (Control control in form.Controls) {
                    var handle = control.Handle;
                    Check(control.Left >= 0 && control.Top >= 0 && control.Right <= form.ClientSize.Width && control.Bottom <= form.ClientSize.Height, "Control outside installer bounds: " + control.Text);
                    using (var child = new Bitmap(control.Width,control.Height)) {
                        control.DrawToBitmap(child,new Rectangle(Point.Empty,child.Size));
                        graphics.DrawImageUnscaled(child,control.Location);
                    }
                }
            }
            image.Save(file);
        }
    }
    sealed class Fixture {
        public string Base, Profile, Firefox, Ini;
        public Fixture(bool previousTheme) {
            Base = Path.Combine(root, Guid.NewGuid().ToString("N"));
            Profile = Path.Combine(Base, "Profiles", "temporary.default-release");
            Firefox = Path.Combine(Base, "Firefox"); Ini = Path.Combine(Base, "profiles.ini");
            Directory.CreateDirectory(Profile); Directory.CreateDirectory(Path.Combine(Firefox, "defaults", "pref"));
            File.Copy(realFirefox, Path.Combine(Firefox, "firefox.exe"));
            File.WriteAllText(Ini, "[Profile0]\r\nName=Perfil de teste\r\nIsRelative=1\r\nPath=Profiles/temporary.default-release\r\n\r\n[InstallTEST]\r\nDefault=Profiles/temporary.default-release\r\n");
            File.WriteAllText(Path.Combine(Profile,"prefs.js"), "// Existing Firefox preferences — leave intact\r\n");
            File.WriteAllText(Path.Combine(Profile,"places.sqlite"), "BOOKMARKS SENTINEL");
            File.WriteAllText(Path.Combine(Profile,"logins.json"), "PASSWORDS SENTINEL");
            if (previousTheme) {
                Directory.CreateDirectory(Path.Combine(Profile, "chrome"));
                File.WriteAllText(Path.Combine(Profile,"chrome","userChrome.css"), "/* My previous theme */");
                File.WriteAllText(Path.Combine(Profile,"user.js"), "// My preferences\r\nuser_pref(\"test.keep\", true);\r\n");
                File.WriteAllText(Path.Combine(Firefox,"firefox.cfg"), "// Safari Golden Gate previous loader\r\n");
                File.WriteAllText(Path.Combine(Firefox,"defaults","pref","autoconfig.js"), "// Safari Golden Gate previous configuration\r\n");
            }
        }
        public string Install() { return Engine.Install(Profile, Firefox, Ini); }
        public void Sentinels() {
            Check(File.ReadAllText(Path.Combine(Profile,"places.sqlite")) == "BOOKMARKS SENTINEL", "Bookmarks changed");
            Check(File.ReadAllText(Path.Combine(Profile,"logins.json")) == "PASSWORDS SENTINEL", "Passwords changed");
            Check(File.ReadAllText(Path.Combine(Profile,"prefs.js")).Contains("leave intact"), "prefs.js changed");
        }
    }
    [STAThread]
    public static int Main(string[] args) {
        try {
            AppContext.SetSwitch("Switch.System.IO.UseLegacyPathHandling", false);
            AppContext.SetSwitch("Switch.System.IO.BlockLongPaths", false);
            realFirefox = args[0]; root = Path.Combine(args[1], "sandbox"); Directory.CreateDirectory(root);
            Engine.IgnoreRunningFirefoxForTests = true;
            string merged = Engine.MergePreferences("user_pref(\"existing\", 42);\n", "user_pref(\"theme\", true);");
            Check(merged.Contains("existing"), "Existing preference lost");
            Check(Engine.MergePreferences(merged,"user_pref(\"theme\", true);") == merged, "Merge is not idempotent");
            Throws(() => Engine.MergePreferences("// BEGIN SAFARI GOLDEN GATE\n", ""), "Incomplete preference markers");
            foreach (string unsafeName in new[] { "../outside", "C:/outside", "/outside", "\\outside", "sub/../../outside" })
                Throws(() => Engine.SafeEntryPath(root, unsafeName), "Archive traversal");
            Check(Engine.SafeEntryPath(root,"chrome/userChrome.css").StartsWith(root), "Valid archive entry failed");
            var fresh = new Fixture(false); string freshBackup = fresh.Install(); fresh.Sentinels();
            Check(File.Exists(Path.Combine(fresh.Profile,"chrome","golden-gate","content","bootstrap.js")), "Theme controller missing");
            string currentBootstrap = File.ReadAllText(Path.Combine(fresh.Profile,"chrome","golden-gate","content","bootstrap.js"));
            foreach (string feature in new[] { "interface-layout", "adaptive-colors", "liquid-glass-menus" })
                Check(currentBootstrap.Contains("id: \"" + feature + "\""), "Latest settings missing: " + feature);
            string currentChrome = File.ReadAllText(Path.Combine(fresh.Profile,"chrome","userChrome.css"));
            foreach (string sheet in new[] { "golden-gate-interface.css", "golden-gate-adaptive-colors.css", "golden-gate-split-tabs.css", "golden-gate-private.css" }) {
                Check(File.Exists(Path.Combine(fresh.Profile,"chrome",sheet)), "Latest theme sheet missing: " + sheet);
                Check(currentChrome.Contains("@import \"" + sheet + "\";"), "Latest theme sheet is not enabled: " + sheet);
            }
            Check(File.Exists(Path.Combine(fresh.Profile,"chrome","golden-gate-private-content.css")), "Private page palette missing");
            Check(File.ReadAllText(Path.Combine(fresh.Profile,"chrome","userContent.css")).Contains("golden-gate-private-content.css"), "Private page palette is not enabled");
            Check(File.Exists(Path.Combine(fresh.Profile,"chrome","golden-gate","content","interface.js")), "Native Spotlight controller missing");
            Check(File.ReadAllText(Path.Combine(fresh.Profile,"chrome","customChrome.css")).Contains("text-overflow: clip !important;"), "Latest tab-title clipping missing");
            Check(!Directory.Exists(Path.Combine(fresh.Profile,"assets")) && !File.Exists(Path.Combine(fresh.Profile,"READTEST.md")), "Presentation draft was packaged as runtime");
            Check(File.Exists(Path.Combine(fresh.Profile,"chrome","golden-gate","content","updates.js")), "Update checker missing from installer");
            Check(File.ReadAllText(Path.Combine(fresh.Profile,"chrome","golden-gate","content","release.js")).Contains("carlosjrrr/Safari-Golden-Gate"), "Release repository metadata missing");
            Check(File.Exists(Path.Combine(fresh.Profile,"chrome","GoldenGate.LICENSE")), "License missing");
            Check(File.ReadAllText(Path.Combine(fresh.Firefox,"defaults","pref","autoconfig.js")).Contains("general.config.filename"), "Loader missing");
            Check(File.Exists(Path.Combine(freshBackup,"SUCCESS.txt")), "Missing backup manifest");
            Check(!Directory.Exists(Path.Combine(fresh.Profile,"chrome","golden-gate","content","fonts")), "Unchecked component installed font files");
            Check(File.ReadAllText(Path.Combine(fresh.Profile,"chrome","golden-gate","content","installation.js")).Contains("sfPro: false"), "Unchecked component did not select system font");
            Check(!File.ReadAllText(Path.Combine(fresh.Profile,"user.js")).Contains("font.sf-pro"), "Font choice forced on every startup");
            var withFonts = new Fixture(false);
            Engine.Install(withFonts.Profile,withFonts.Firefox,withFonts.Ini,true); withFonts.Sentinels();
            string fontContent = Path.Combine(withFonts.Profile,"chrome","golden-gate","content");
            Check(Directory.GetFiles(Path.Combine(fontContent,"fonts"),"*.otf").Length == 8,"Font faces missing");
            Check(File.Exists(Path.Combine(fontContent,"fonts","SF-Pro-License.rtf")),"SF Pro license missing");
            Check(File.ReadAllText(Path.Combine(fontContent,"installation.js")).Contains("sfPro: true"),"Checked component not enabled");
            Check(File.ReadAllText(Path.Combine(fontContent,"sf-pro-faces.css")) == Engine.BundledFontCss(),"Bundled font CSS not installed");
            using (var sha = System.Security.Cryptography.SHA256.Create()) {
                foreach (string face in Engine.FontFaces) {
                    string name = "SF-Pro-Text-" + face + ".otf";
                    string expected = Convert.ToBase64String(sha.ComputeHash(Engine.PayloadFile("optional-fonts/" + name)));
                    using (var input = File.OpenRead(Path.Combine(fontContent,"fonts",name)))
                        Check(Convert.ToBase64String(sha.ComputeHash(input)) == expected,"Font bytes changed: " + face);
                }
            }
            File.WriteAllText(Path.Combine(withFonts.Profile,"font-preview.html"),"<!doctype html><meta charset=\"utf-8\"><link rel=\"stylesheet\" href=\"chrome/golden-gate/content/sf-pro-faces.css\"><style>body{font:400 28px 'Golden Gate SF Pro',serif;margin:50px;background:#f5f5f7;color:#1c1c1e}h1{font-weight:700}em{font-style:italic}</style><h1>Golden Gate — SF Pro</h1><p>Interface leve. Navegação refinada.</p><p><em>Itálico preservado.</em> <strong>Negrito preservado.</strong></p><p id=\"status\">Verificando fonte…</p><script>document.fonts.load(\"400 28px 'Golden Gate SF Pro'\").then(f=>{document.getElementById('status').textContent=f.length?'SF Pro carregada do perfil ✓':'Falha ao carregar SF Pro';});</script>",new UTF8Encoding(false));
            Console.WriteLine("Font QA profile: " + withFonts.Profile);
            string previousChoice = File.ReadAllText(Path.Combine(fontContent,"installation.js"));
            string fontBackup = Engine.Install(withFonts.Profile,withFonts.Firefox,withFonts.Ini,false);
            Check(!Directory.Exists(Path.Combine(fontContent,"fonts")),"Opt-out update retained bundled fonts");
            Check(File.ReadAllText(Path.Combine(fontContent,"installation.js")) != previousChoice,"Update reused one-time choice revision");
            Check(Directory.GetFiles(Path.Combine(fontBackup,"chrome","golden-gate","content","fonts"),"*.otf").Length == 8,"Font update backup incomplete");
            // Keep a checked installation for the optional, isolated Firefox rendering test.
            Engine.Install(withFonts.Profile,withFonts.Firefox,withFonts.Ini,true);
            var update = new Fixture(true); string backup = update.Install(); update.Sentinels();
            Check(File.ReadAllText(Path.Combine(backup,"chrome","userChrome.css")) == "/* My previous theme */", "Previous theme backup changed");
            Check(File.ReadAllText(Path.Combine(update.Profile,"user.js")).Contains("test.keep"), "Existing user.js settings lost");
            update.Install();
            Check(File.ReadAllText(Path.Combine(update.Profile,"user.js")).Split(new[] { "// BEGIN SAFARI GOLDEN GATE" }, StringSplitOptions.None).Length == 2, "Update duplicated preference block");
            var conflict = new Fixture(true); File.WriteAllText(Path.Combine(conflict.Firefox,"firefox.cfg"),"// Managed by a different application");
            Throws(() => conflict.Install(), "Foreign AutoConfig");
            Check(File.ReadAllText(Path.Combine(conflict.Profile,"chrome","userChrome.css")) == "/* My previous theme */", "Conflict changed profile");
            var otherLoader = new Fixture(false); File.WriteAllText(Path.Combine(otherLoader.Firefox,"defaults","pref","corporate.js"),"pref(\"general.config.filename\", \"managed.cfg\");");
            Throws(() => otherLoader.Install(), "Differently named AutoConfig loader");
            foreach (string checkpoint in new[] { "staged", "chrome-installed", "before-file-0", "before-file-1", "before-file-2" }) {
                var failed = new Fixture(true);
                string beforePrefs = File.ReadAllText(Path.Combine(failed.Profile,"user.js"));
                Engine.Checkpoint = name => { if (name == checkpoint) throw new IOException("Injected failure: " + name); };
                Throws(() => failed.Install(), checkpoint);
                Engine.Checkpoint = null;
                Check(File.ReadAllText(Path.Combine(failed.Profile,"chrome","userChrome.css")) == "/* My previous theme */", "Rollback did not restore chrome at " + checkpoint);
                Check(File.ReadAllText(Path.Combine(failed.Profile,"user.js")) == beforePrefs, "Rollback did not restore user.js at " + checkpoint);
                Check(File.ReadAllText(Path.Combine(failed.Firefox,"firefox.cfg")) == "// Safari Golden Gate previous loader\r\n", "Rollback did not restore loader");
                Check(!Directory.GetDirectories(failed.Profile,".golden-gate-stage-*").Any(), "Staging directory leaked");
                failed.Sentinels();
            }
            var invalid = new Fixture(false);
            var freshFailure = new Fixture(false);
            Engine.Checkpoint = name => { if (name == "before-file-2") throw new IOException("Fresh install failure"); };
            Throws(() => freshFailure.Install(), "Fresh installation rollback");
            Engine.Checkpoint = null;
            Check(!Directory.Exists(Path.Combine(freshFailure.Profile,"chrome")), "Fresh rollback left a theme installed");
            Check(!File.Exists(Path.Combine(freshFailure.Profile,"user.js")), "Fresh rollback left preferences installed");
            Check(!File.Exists(Path.Combine(freshFailure.Firefox,"firefox.cfg")), "Fresh rollback left loader installed");
            freshFailure.Sentinels();
            var fontFailure = new Fixture(true);
            Engine.Checkpoint = name => { if (name == "chrome-installed") throw new IOException("Font component failure"); };
            Throws(() => Engine.Install(fontFailure.Profile,fontFailure.Firefox,fontFailure.Ini,true),"Font installation rollback");
            Engine.Checkpoint = null;
            Check(File.ReadAllText(Path.Combine(fontFailure.Profile,"chrome","userChrome.css")) == "/* My previous theme */","Font rollback changed previous theme");
            Check(!Directory.Exists(Path.Combine(fontFailure.Profile,"chrome","golden-gate","content","fonts")),"Failed font installation left fonts in profile");
            var release = System.Reflection.Assembly.LoadFile(Path.Combine(args[1],"Safari-Golden-Gate-Setup.exe"));
            Check(release.GetType("SafariGoldenGate.Engine").GetField("Checkpoint") == null, "Release includes failure-injection hooks");
            Check(release.GetType("SafariGoldenGate.Engine").GetField("IgnoreRunningFirefoxForTests") == null, "Release bypasses Firefox safety check");
            Throws(() => Engine.Install(Path.GetDirectoryName(invalid.Profile),invalid.Firefox,invalid.Ini), "Unregistered profile");
            // Installation-specific defaults outrank stale Profile/Default markers.
            string second = Path.Combine(invalid.Base,"Profiles","second.default"); Directory.CreateDirectory(second);
            File.AppendAllText(invalid.Ini,"\r\n[Profile1]\r\nName=Outro\r\nIsRelative=1\r\nPath=Profiles/second.default\r\nDefault=1\r\n\r\n[BackgroundTasksProfiles]\r\nBackgroundTask=not-a-user-profile\r\n");
            var discovered = Discovery.Profiles(invalid.Ini);
            Check(discovered.Count == 2, "Background tasks listed as user profiles");
            Check(discovered[0].Recommended && Discovery.SamePath(discovered[0].Folder,invalid.Profile), "Wrong recommended default profile");
            Application.EnableVisualStyles(); Application.SetCompatibleTextRenderingDefault(false);
            using (var welcome = new WelcomeForm()) {
                Check(((Button)welcome.AcceptButton).Text == "Continuar", "Welcome primary action missing");
                Check(welcome.Controls.OfType<PictureBox>().Count() == 1, "Welcome logo missing");
                Check(welcome.Icon != null, "App icon missing");
                Render(welcome,Path.Combine(args[1],"welcome-preview.png"));
                Check(welcome.DialogResult == DialogResult.None, "Welcome unexpectedly advanced");
                typeof(Button).GetMethod("OnClick",System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance).Invoke(welcome.AcceptButton,new object[] { EventArgs.Empty });
                Check(welcome.DialogResult == DialogResult.OK, "Continue did not advance to installation");
            }
            using (var form = new InstallerForm(invalid.Ini,invalid.Firefox)) {
                Check(form.Controls.OfType<PictureBox>().Count() == 1, "Installation page logo missing");
                Check(form.Controls.OfType<CheckBox>().Single().Text.StartsWith("Instalar SF Pro"),"Font checkbox missing");
                using (var license = new RichTextBox()) {
                    license.Rtf = Encoding.UTF8.GetString(Engine.PayloadFile("optional-fonts/SF-Pro-License.rtf"));
                    Check(license.Text.Contains("APPLE"),"Font license cannot be read");
                }
                Render(form,Path.Combine(args[1],"installer-preview.png"));
            }
            Console.WriteLine("PASS: " + checks + " installer checks. All installation writes stayed in " + root);
            return 0;
        } catch (Exception error) { Console.Error.WriteLine(error); return 1; }
    }
}
