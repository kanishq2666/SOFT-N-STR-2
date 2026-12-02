using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Text;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace AshokaBroadcastHost
{
    internal static class Program
    {
        [DllImport("user32.dll")]
        private static extern bool SetProcessDpiAwarenessContext(IntPtr value);

        [DllImport("user32.dll")]
        private static extern bool SetProcessDPIAware();

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

        [DllImport("user32.dll", CharSet = CharSet.Auto)]
        private static extern IntPtr FindWindow(string lpClassName, string lpWindowName);

        [DllImport("user32.dll")]
        private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        [DllImport("user32.dll")]
        private static extern bool SetForegroundWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool IsWindowVisible(IntPtr hWnd);

        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern uint SetThreadExecutionState(uint esFlags);

        private const uint ES_CONTINUOUS = 0x80000000;
        private const uint ES_SYSTEM_REQUIRED = 0x00000001;
        private const uint ES_DISPLAY_REQUIRED = 0x00000002;
        private const uint ES_AWAYMODE_REQUIRED = 0x00000040;

        private const string StudioTitle = "ASHOKA MSO PLAYLIST 5.0 PRO";
        private const string BackendHealthUrl = "http://127.0.0.1:38550/api/health";
        private const string WebView2BootstrapperUrl = "https://go.microsoft.com/fwlink/p/?LinkId=2124703";

        private static bool _isOutputMode = false;
        private static bool _safeGpuMode = false;
        private static int _displayIndex = 2;
        private static string _fitMode = "fill";
        private static string _cleanFlag = "0";
        private static int _argLeft = 0;
        private static int _argTop = 0;
        private static int _argWidth = 0;
        private static int _argHeight = 0;
        private static bool _hasExplicitBounds = false;

        private static void PreventWindowsSleep()
        {
            try
            {
                // Keep Windows system & 2nd HDMI Display permanently awake for 24/7 broadcast until user closes app
                if (SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED | ES_AWAYMODE_REQUIRED) == 0)
                {
                    SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED);
                }
            }
            catch { }
        }

        private static void RestoreWindowsSleep()
        {
            try
            {
                SetThreadExecutionState(ES_CONTINUOUS);
            }
            catch { }
        }

        [STAThread]
        private static void Main(string[] args)
        {
            EnablePerMonitorDpi();
            PreventWindowsSleep();
            ParseArguments(args);

            try
            {
                Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
                Application.ThreadException += delegate(object sender, ThreadExceptionEventArgs e) { };
                AppDomain.CurrentDomain.UnhandledException += delegate(object sender, UnhandledExceptionEventArgs e) { };
            }
            catch { }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            Mutex studioMutex = null;
            if (!_isOutputMode)
            {
                bool createdNew = false;
                try
                {
                    studioMutex = new Mutex(true, "Local\\Ashoka_MSO_Playlist_Studio_Win32", out createdNew);
                }
                catch
                {
                    createdNew = true;
                }

                if (!createdNew)
                {
                    if (FocusExistingStudioWindow())
                    {
                        return;
                    }
                    // Previous instance had no visible window (zombie/headless) — clean it up and launch immediately
                    KillStaleHeadlessStudioProcesses();
                    try { if (studioMutex != null) { studioMutex.Dispose(); studioMutex = null; } } catch { }
                    try { studioMutex = new Mutex(true, "Local\\Ashoka_MSO_Playlist_Studio_Win32", out createdNew); } catch { }
                }
            }

            string exeDir = Path.GetDirectoryName(Application.ExecutablePath);
            if (string.IsNullOrEmpty(exeDir))
            {
                exeDir = AppDomain.CurrentDomain.BaseDirectory;
            }
            if (!_safeGpuMode)
            {
                try
                {
                    string safeFlagPath = Path.Combine(Path.Combine(exeDir, "data"), "gpu_safe_mode.flag");
                    if (File.Exists(safeFlagPath))
                    {
                        _safeGpuMode = true;
                    }
                }
                catch { }
            }

            try
            {
                RunWebView2Host(exeDir);
            }
            catch
            {
                // Guaranteed fallback if WebView2 DLLs fail to bind on any Windows machine:
                // start backend and launch clean frameless standalone Edge/Chrome app window immediately.
                bool up = EnsureBackendRunning(exeDir);
                string fallbackUrl = BuildTargetUrl(exeDir, up);
                if (!TryLaunchStandaloneWindowFallback(fallbackUrl))
                {
                    try
                    {
                        Process.Start(new ProcessStartInfo(fallbackUrl) { UseShellExecute = true });
                    }
                    catch { }
                }
            }
            finally
            {
                if (studioMutex != null)
                {
                    try { studioMutex.ReleaseMutex(); } catch { }
                    try { studioMutex.Dispose(); } catch { }
                    GC.KeepAlive(studioMutex);
                }
            }
        }

        private static void RunWebView2Host(string exeDir)
        {
            Form hostForm = CreateHostForm(exeDir);
            WebView2 webView = new WebView2();
            webView.Dock = DockStyle.Fill;
            webView.DefaultBackgroundColor = _isOutputMode ? Color.Black : Color.FromArgb(6, 8, 14);

            // Lazy notice label: created ONLY if WebView2 Runtime is missing and needs one-time setup
            Label setupNoticeLabel = null;
            Action<string> showEmergencyNotice = delegate(string msg)
            {
                try
                {
                    if (hostForm.IsDisposed) return;
                    if (setupNoticeLabel == null)
                    {
                        setupNoticeLabel = new Label();
                        setupNoticeLabel.Dock = DockStyle.Fill;
                        setupNoticeLabel.TextAlign = ContentAlignment.MiddleCenter;
                        setupNoticeLabel.ForeColor = Color.FromArgb(251, 191, 36);
                        setupNoticeLabel.BackColor = _isOutputMode ? Color.Black : Color.FromArgb(6, 8, 14);
                        setupNoticeLabel.Font = new Font("Segoe UI", 12f, FontStyle.Bold);
                        hostForm.Controls.Add(setupNoticeLabel);
                    }
                    setupNoticeLabel.Text = msg;
                    setupNoticeLabel.Visible = true;
                    setupNoticeLabel.BringToFront();
                }
                catch { }
            };

            hostForm.Controls.Add(webView);
            webView.BringToFront();

            bool isFullscreenStudio = false;
            FormBorderStyle savedBorder = hostForm.FormBorderStyle;
            FormWindowState savedState = hostForm.WindowState;
            Rectangle savedBounds = hostForm.Bounds;

            Action toggleFullscreen = delegate()
            {
                if (_isOutputMode) return;
                if (!isFullscreenStudio)
                {
                    savedBorder = hostForm.FormBorderStyle;
                    savedState = hostForm.WindowState;
                    savedBounds = hostForm.Bounds;
                    hostForm.WindowState = FormWindowState.Normal;
                    hostForm.FormBorderStyle = FormBorderStyle.None;
                    hostForm.Bounds = Screen.FromControl(hostForm).Bounds;
                    isFullscreenStudio = true;
                }
                else
                {
                    hostForm.FormBorderStyle = savedBorder;
                    hostForm.Bounds = savedBounds;
                    hostForm.WindowState = savedState;
                    isFullscreenStudio = false;
                }
            };

            hostForm.KeyPreview = true;
            hostForm.KeyDown += delegate(object sender, KeyEventArgs e)
            {
                if (_isOutputMode && e.KeyCode == Keys.Escape)
                {
                    e.Handled = true;
                    hostForm.Close();
                }
                else if (!_isOutputMode && e.KeyCode == Keys.F11)
                {
                    e.Handled = true;
                    toggleFullscreen();
                }
            };

            webView.KeyDown += delegate(object sender, KeyEventArgs e)
            {
                if (_isOutputMode && e.KeyCode == Keys.Escape)
                {
                    e.Handled = true;
                    hostForm.Close();
                }
                else if (!_isOutputMode && e.KeyCode == Keys.F11)
                {
                    e.Handled = true;
                    toggleFullscreen();
                }
            };

            bool coreReady = false;
            bool backendCheckDone = false;
            bool backendIsUp = false;
            bool navigated = false;
            bool uiPaintedReceived = false;
            bool relaunchingSafeGpu = false;
            bool skipBackendShutdownOnClose = false;
            int initAttempt = 0;
            int navRetries = 0;
            int processFailedReloadCount = 0;
            int gpuCrashCount = 0;
            int backendCheckInFlight = 0;
            System.Windows.Forms.Timer navRetryTimer = new System.Windows.Forms.Timer();
            navRetryTimer.Interval = 250;
            System.Windows.Forms.Timer paintWatchdogTimer = new System.Windows.Forms.Timer();
            paintWatchdogTimer.Interval = 9000;
            System.Windows.Forms.Timer keepAwakeTimer = new System.Windows.Forms.Timer();
            keepAwakeTimer.Interval = 60000;
            keepAwakeTimer.Tick += delegate(object ks, EventArgs ke)
            {
                PreventWindowsSleep();
            };
            keepAwakeTimer.Start();

            Action triggerSafeGpuRelaunch = delegate()
            {
                if (_safeGpuMode || relaunchingSafeGpu || hostForm.IsDisposed) return;
                relaunchingSafeGpu = true;
                try
                {
                    string dataDir = Path.Combine(exeDir, "data");
                    Directory.CreateDirectory(dataDir);
                    File.WriteAllText(Path.Combine(dataDir, "gpu_safe_mode.flag"), "1");
                }
                catch { }
                try
                {
                    ProcessStartInfo rPsi = new ProcessStartInfo();
                    rPsi.FileName = Application.ExecutablePath;
                    if (_isOutputMode)
                    {
                        Rectangle r = ResolveOutputBounds();
                        rPsi.Arguments = "--safe-gpu --output --display=" + _displayIndex + " --fit=" + _fitMode + " --clean=" + _cleanFlag +
                                         " --left=" + r.X + " --top=" + r.Y + " --width=" + r.Width + " --height=" + r.Height;
                    }
                    else
                    {
                        rPsi.Arguments = "--safe-gpu";
                    }
                    rPsi.WorkingDirectory = exeDir;
                    rPsi.UseShellExecute = false;
                    Process.Start(rPsi);
                    skipBackendShutdownOnClose = true;
                    hostForm.Close();
                }
                catch { }
            };

            paintWatchdogTimer.Tick += delegate(object pwS, EventArgs pwE)
            {
                paintWatchdogTimer.Stop();
                if (hostForm.IsDisposed || uiPaintedReceived || relaunchingSafeGpu) return;
                if (!IsBackendHealthy())
                {
                    navRetryTimer.Start();
                    return;
                }
                if (!_safeGpuMode)
                {
                    // Page loaded from local backend but Chromium GPU compositor failed to paint a frame -> auto-switch to safe software compositing
                    triggerSafeGpuRelaunch();
                }
                else
                {
                    try
                    {
                        if (webView.CoreWebView2 != null)
                        {
                            webView.CoreWebView2.Reload();
                        }
                    }
                    catch { }
                }
            };

            System.Windows.Forms.Timer backendWatchdogTimer = null;
            if (!_isOutputMode)
            {
                backendWatchdogTimer = new System.Windows.Forms.Timer();
                backendWatchdogTimer.Interval = 15000;
                backendWatchdogTimer.Tick += delegate(object bs, EventArgs be)
                {
                    if (hostForm.IsDisposed) return;
                    if (Interlocked.CompareExchange(ref backendCheckInFlight, 1, 0) != 0) return;
                    ThreadPool.QueueUserWorkItem(delegate(object st)
                    {
                        try
                        {
                            if (!IsBackendHealthy())
                            {
                                bool recovered = EnsureBackendRunning(exeDir);
                                if (recovered) backendIsUp = true;
                            }
                        }
                        catch { }
                        finally
                        {
                            Interlocked.Exchange(ref backendCheckInFlight, 0);
                        }
                    });
                };
                backendWatchdogTimer.Start();
            }

            Action navigateToCurrentTarget = delegate()
            {
                try
                {
                    if (hostForm.IsDisposed || webView.CoreWebView2 == null) return;
                    string targetUrl = BuildTargetUrl(exeDir, true);
                    webView.Source = new Uri(targetUrl);
                    if (!uiPaintedReceived)
                    {
                        paintWatchdogTimer.Stop();
                        paintWatchdogTimer.Start();
                    }
                }
                catch { }
            };

            navRetryTimer.Tick += delegate(object ts, EventArgs te)
            {
                navRetryTimer.Stop();
                if (hostForm.IsDisposed || webView.CoreWebView2 == null) return;
                if (IsBackendHealthy())
                {
                    backendIsUp = true;
                    navigateToCurrentTarget();
                    return;
                }
                if (navRetries < 80)
                {
                    navRetries++;
                    if (navRetries == 12 || navRetries == 36)
                    {
                        ThreadPool.QueueUserWorkItem(delegate(object st) { EnsureBackendRunning(exeDir); });
                    }
                    navRetryTimer.Start();
                    return;
                }
                // Keep retrying backend rather than loading broken file:// ES module path
                navRetries = 0;
                ThreadPool.QueueUserWorkItem(delegate(object st) { EnsureBackendRunning(exeDir); });
                navRetryTimer.Start();
            };

            Action tryNavigate = delegate()
            {
                if (navigated || !coreReady || !backendCheckDone) return;
                navigated = true;
                if (backendIsUp || IsBackendHealthy())
                {
                    backendIsUp = true;
                    navigateToCurrentTarget();
                }
                else
                {
                    if (!_isOutputMode)
                    {
                        showEmergencyNotice("ASHOKA CABLE TV PLAYOUT\r\nStarting Broadcast Engine...");
                    }
                    navRetryTimer.Start();
                }
            };

            Action<string, string, bool> startWebViewOnSta = null;

            webView.CoreWebView2InitializationCompleted += delegate(object sender, CoreWebView2InitializationCompletedEventArgs initArgs)
            {
                if (!initArgs.IsSuccess)
                {
                    // Never leave a blank window if EnsureCoreWebView2Async fails (e.g. locked profile folder)
                    try
                    {
                        if (initAttempt <= 1 && startWebViewOnSta != null)
                        {
                            string localFolder = FindLocalWebView2Folder();
                            string altDir = Path.Combine(
                                Path.GetTempPath(),
                                (_isOutputMode ? ("Ashoka_WV2_Out_" + _displayIndex) : "Ashoka_WV2_Studio") + "_" + Process.GetCurrentProcess().Id
                            );
                            startWebViewOnSta(localFolder, altDir, true);
                            return;
                        }
                        string fallbackUrl = BuildTargetUrl(exeDir, backendIsUp || IsBackendHealthy());
                        if (TryLaunchStandaloneWindowFallback(fallbackUrl))
                        {
                            skipBackendShutdownOnClose = true;
                            hostForm.Close();
                        }
                    }
                    catch { }
                    return;
                }

                CoreWebView2 core = webView.CoreWebView2;
                try { core.Settings.AreDefaultContextMenusEnabled = false; } catch { }
                try { core.Settings.IsStatusBarEnabled = false; } catch { }
                try { core.Settings.IsZoomControlEnabled = false; } catch { }
                try { core.Settings.IsBuiltInErrorPageEnabled = false; } catch { }
                try { core.Settings.AreDevToolsEnabled = false; } catch { }

                // Inject native host IPC flags + all installed Windows system fonts (including Tamil / regional / custom fonts) into JS on frame 0
                try
                {
                    StringBuilder sb = new StringBuilder();
                    sb.Append("window.__ASHOKA_INSTALLED_SOFTWARE__ = true;");
                    sb.Append("window.__ASHOKA_NATIVE_HOST_IPC__ = true;");
                    sb.Append("window.__ASHOKA_SYSTEM_FONTS__ = [");
                    using (InstalledFontCollection ifc = new InstalledFontCollection())
                    {
                        FontFamily[] fams = ifc.Families;
                        bool first = true;
                        for (int fi = 0; fi < fams.Length; fi++)
                        {
                            string fn = fams[fi] != null ? fams[fi].Name : null;
                            if (string.IsNullOrWhiteSpace(fn)) continue;
                            if (!first) sb.Append(",");
                            first = false;
                            sb.Append("\"");
                            sb.Append(fn.Replace("\\", "\\\\").Replace("\"", "\\\""));
                            sb.Append("\"");
                        }
                    }
                    sb.Append("];");
                    core.AddScriptToExecuteOnDocumentCreatedAsync(sb.ToString());
                }
                catch { }

                core.WebMessageReceived += delegate(object wmSender, CoreWebView2WebMessageReceivedEventArgs wmArgs)
                {
                    try
                    {
                        string rawJson = wmArgs.WebMessageAsJson;
                        if (string.IsNullOrWhiteSpace(rawJson)) return;
                        string msgType = ExtractJsonString(rawJson, "type");
                        string reqId = ExtractJsonString(rawJson, "requestId");
                        if (string.IsNullOrEmpty(msgType)) return;

                        if (string.Equals(msgType, "ASHOKA_UI_PAINTED", StringComparison.Ordinal))
                        {
                            uiPaintedReceived = true;
                            try
                            {
                                if (!hostForm.IsDisposed)
                                {
                                    hostForm.BeginInvoke((Action)delegate()
                                    {
                                        paintWatchdogTimer.Stop();
                                        if (setupNoticeLabel != null) setupNoticeLabel.Visible = false;
                                        webView.BringToFront();
                                    });
                                }
                            }
                            catch { }
                            return;
                        }

                        if (string.Equals(msgType, "ASHOKA_OPEN_DISPLAY", StringComparison.Ordinal))
                        {
                            int dispIdx = ExtractJsonInt(rawJson, "displayIndex", 2);
                            string fitVal = ExtractJsonString(rawJson, "fitMode");
                            if (string.IsNullOrEmpty(fitVal)) fitVal = "fill";
                            bool cleanVal = ExtractJsonBool(rawJson, "cleanMode", false);
                            ThreadPool.QueueUserWorkItem(delegate(object st)
                            {
                                bool launched = LaunchOutputChildDirect(dispIdx, fitVal, cleanVal);
                                try
                                {
                                    if (!hostForm.IsDisposed)
                                    {
                                        hostForm.BeginInvoke((Action)delegate()
                                        {
                                            try
                                            {
                                                core.PostWebMessageAsJson(
                                                    "{\"type\":\"ASHOKA_OPEN_DISPLAY_RESULT\",\"requestId\":\"" + JsonEscape(reqId) + "\",\"ok\":" + (launched ? "true" : "false") + "}"
                                                );
                                            }
                                            catch { }
                                        });
                                    }
                                }
                                catch { }
                            });
                            return;
                        }

                        if (string.Equals(msgType, "ASHOKA_NATIVE_PICK_FILES", StringComparison.Ordinal))
                        {
                            string kind = ExtractJsonString(rawJson, "kind");
                            if (string.IsNullOrEmpty(kind)) kind = "video";
                            hostForm.BeginInvoke((Action)delegate()
                            {
                                string replyJson = HandleForegroundPickFiles(hostForm, reqId, kind);
                                try { core.PostWebMessageAsJson(replyJson); } catch { }
                            });
                            return;
                        }

                        if (string.Equals(msgType, "ASHOKA_NATIVE_PICK_FOLDER", StringComparison.Ordinal))
                        {
                            string kind = ExtractJsonString(rawJson, "kind");
                            if (string.IsNullOrEmpty(kind)) kind = "video";
                            hostForm.BeginInvoke((Action)delegate()
                            {
                                string replyJson = HandleForegroundPickFolder(hostForm, reqId, kind);
                                try { core.PostWebMessageAsJson(replyJson); } catch { }
                            });
                            return;
                        }
                    }
                    catch { }
                };

                core.PermissionRequested += delegate(object ps, CoreWebView2PermissionRequestedEventArgs pArgs)
                {
                    try
                    {
                        pArgs.State = CoreWebView2PermissionState.Allow;
                        pArgs.SavesInProfile = true;
                    }
                    catch { }
                };

                core.WindowCloseRequested += delegate(object ws, object wArgs)
                {
                    try { hostForm.Close(); } catch { }
                };

                core.NewWindowRequested += delegate(object ns, CoreWebView2NewWindowRequestedEventArgs nwArgs)
                {
                    try
                    {
                        string uri = nwArgs.Uri ?? "";
                        if (uri.IndexOf("output=true", StringComparison.OrdinalIgnoreCase) >= 0)
                        {
                            nwArgs.Handled = true;
                            string capturedUri = uri;
                            ThreadPool.QueueUserWorkItem(delegate(object st)
                            {
                                LaunchOutputChildFromUri(capturedUri);
                            });
                        }
                        else if (uri.StartsWith("http://127.0.0.1:38550", StringComparison.OrdinalIgnoreCase))
                        {
                            nwArgs.Handled = true;
                        }
                    }
                    catch { }
                };

                core.NavigationCompleted += delegate(object navS, CoreWebView2NavigationCompletedEventArgs navArgs)
                {
                    try
                    {
                        if (!navArgs.IsSuccess && navRetries < 25)
                        {
                            navRetries++;
                            navRetryTimer.Start();
                            return;
                        }
                        if (setupNoticeLabel != null)
                        {
                            setupNoticeLabel.Visible = false;
                        }
                        webView.BringToFront();
                        if (!_isOutputMode)
                        {
                            webView.Focus();
                        }
                    }
                    catch { }
                };

                // 24/7 Self-healing: if Chromium renderer/GPU process exits or becomes unresponsive after hours of playout,
                // automatically reload or switch to safe GPU compositing instead of staying frozen/black.
                core.ProcessFailed += delegate(object pfS, CoreWebView2ProcessFailedEventArgs pfArgs)
                {
                    try
                    {
                        if (hostForm.IsDisposed) return;
                        CoreWebView2ProcessFailedKind kind = pfArgs.ProcessFailedKind;
                        if (kind == CoreWebView2ProcessFailedKind.GpuProcessExited)
                        {
                            gpuCrashCount++;
                            if (gpuCrashCount >= 2 && !_safeGpuMode)
                            {
                                triggerSafeGpuRelaunch();
                                return;
                            }
                        }
                        bool shouldReload =
                            kind == CoreWebView2ProcessFailedKind.RenderProcessExited ||
                            kind == CoreWebView2ProcessFailedKind.BrowserProcessExited ||
                            kind == CoreWebView2ProcessFailedKind.GpuProcessExited ||
                            kind == CoreWebView2ProcessFailedKind.FrameRenderProcessExited ||
                            kind == CoreWebView2ProcessFailedKind.RenderProcessUnresponsive;
                        if (shouldReload && processFailedReloadCount < 30)
                        {
                            processFailedReloadCount++;
                            ThreadPool.QueueUserWorkItem(delegate(object st)
                            {
                                Thread.Sleep(900);
                                try
                                {
                                    if (!hostForm.IsDisposed)
                                    {
                                        hostForm.BeginInvoke((Action)delegate()
                                        {
                                            if (hostForm.IsDisposed) return;
                                            try
                                            {
                                                if (webView.CoreWebView2 != null)
                                                {
                                                    string recoveryUrl = BuildTargetUrl(exeDir, true);
                                                    webView.Source = new Uri(recoveryUrl);
                                                }
                                            }
                                            catch { }
                                        });
                                    }
                                }
                                catch { }
                            });
                        }
                    }
                    catch { }
                };

                coreReady = true;
                tryNavigate();
            };

            startWebViewOnSta = delegate(string browserFolder, string userDataDir, bool includeExtraFlags)
            {
                if (hostForm.IsDisposed) return;
                initAttempt++;
                try { Directory.CreateDirectory(userDataDir); } catch { }

                CoreWebView2EnvironmentOptions opts = null;
                if (includeExtraFlags)
                {
                    opts = new CoreWebView2EnvironmentOptions();
                    // Universal i3-to-i7 safe Chromium flags: avoid experimental hardware-overlay/zero-copy flags
                    // that produce solid black screens on Intel HD/UHD, hybrid Optimus, and older Windows GPU drivers.
                    string baseArgs =
                        "--autoplay-policy=no-user-gesture-required " +
                        "--disable-features=PreloadMediaEngagementData,MediaEngagementBypassAutoplayPolicies,CalculateNativeWinOcclusion,IntensiveWakeUpThrottling " +
                        "--enable-features=PlatformHEVCDecoderSupport,MediaFoundationD3D11VideoCapture " +
                        "--enable-accelerated-video-decode " +
                        "--disable-hang-monitor " +
                        "--disable-ipc-flooding-protection " +
                        "--disable-background-timer-throttling " +
                        "--disable-renderer-backgrounding " +
                        "--disable-backgrounding-occluded-windows";
                    if (_safeGpuMode)
                    {
                        baseArgs = baseArgs + " --disable-gpu-compositing --disable-direct-composition";
                    }
                    opts.AdditionalBrowserArguments = baseArgs;
                }

                try
                {
                    CoreWebView2Environment.CreateAsync(browserFolder, userDataDir, opts).ContinueWith(
                        delegate(Task<CoreWebView2Environment> envTask)
                        {
                            try
                            {
                                if (hostForm.IsDisposed) return;
                                hostForm.BeginInvoke((Action)delegate()
                                {
                                    if (hostForm.IsDisposed) return;
                                    if (!envTask.IsFaulted && envTask.Result != null)
                                    {
                                        try
                                        {
                                            webView.EnsureCoreWebView2Async(envTask.Result);
                                            return;
                                        }
                                        catch { }
                                    }

                                    // Attempt 2: Retry on STA UI thread with isolated clean profile while keeping autoplay/anti-throttling flags
                                    if (initAttempt == 1)
                                    {
                                        string localFolder = FindLocalWebView2Folder();
                                        string altDir = Path.Combine(
                                            Path.GetTempPath(),
                                            _isOutputMode ? ("Ashoka_WV2_Out_" + _displayIndex) : "Ashoka_WV2_Studio"
                                        );
                                        startWebViewOnSta(localFolder, altDir, true);
                                        return;
                                    }

                                    // Attempt 3: Only attempt silent WebView2 runtime install if already elevated (avoid UAC permission prompt);
                                    // otherwise go straight to standalone frameless Edge/Chrome app window fallback!
                                    if (initAttempt == 2 && IsProcessElevated())
                                    {
                                        showEmergencyNotice("Preparing Ashoka Native Broadcast Engine (one-time setup)...");
                                        ThreadPool.QueueUserWorkItem(delegate(object st)
                                        {
                                            string installedFolder = InstallWebView2Bootstrapper();
                                            try
                                            {
                                                if (!hostForm.IsDisposed)
                                                {
                                                    hostForm.BeginInvoke((Action)delegate()
                                                    {
                                                        if (hostForm.IsDisposed) return;
                                                        string primaryDir = _isOutputMode
                                                            ? Path.Combine(exeDir, "webview_data_display_" + _displayIndex)
                                                            : Path.Combine(exeDir, "webview_data");
                                                        startWebViewOnSta(installedFolder, primaryDir, true);
                                                    });
                                                }
                                            }
                                            catch { }
                                        });
                                        return;
                                    }

                                    // Attempt 4 (Offline emergency fallback if system has zero WebView2 runtime):
                                    string fallbackUrl = BuildTargetUrl(exeDir, backendIsUp);
                                    if (TryLaunchStandaloneWindowFallback(fallbackUrl))
                                    {
                                        skipBackendShutdownOnClose = true;
                                        hostForm.Close();
                                        return;
                                    }

                                    string errDetail = "";
                                    try
                                    {
                                        if (envTask.Exception != null && envTask.Exception.GetBaseException() != null)
                                        {
                                            errDetail = "\r\n(" + envTask.Exception.GetBaseException().Message + ")";
                                        }
                                    }
                                    catch { }
                                    showEmergencyNotice("Unable to start Ashoka display engine. Please check internet for one-time Microsoft WebView2 setup." + errDetail);
                                });
                            }
                            catch { }
                        }
                    );
                }
                catch
                {
                    if (initAttempt == 1)
                    {
                        string localFolder = FindLocalWebView2Folder();
                        string altDir = Path.Combine(Path.GetTempPath(), _isOutputMode ? ("Ashoka_WV2_Out_" + _displayIndex) : "Ashoka_WV2_Studio");
                        startWebViewOnSta(localFolder, altDir, true);
                    }
                    else
                    {
                        string fallbackUrl = BuildTargetUrl(exeDir, backendIsUp);
                        if (TryLaunchStandaloneWindowFallback(fallbackUrl))
                        {
                            skipBackendShutdownOnClose = true;
                            hostForm.Close();
                        }
                    }
                }
            };

            hostForm.Shown += delegate(object sender, EventArgs e)
            {
                if (_isOutputMode)
                {
                    Rectangle r = ResolveOutputBounds();
                    // SWP_NOACTIVATE (0x0010) | SWP_SHOWWINDOW (0x0040): position Display 2 cleanly without stealing Studio focus
                    SetWindowPos(hostForm.Handle, IntPtr.Zero, r.X, r.Y, r.Width, r.Height, 0x0050);
                }
                else
                {
                    // Bring Studio cleanly to foreground immediately on double-click across all Windows PCs
                    try
                    {
                        hostForm.TopMost = true;
                        hostForm.TopMost = false;
                        hostForm.BringToFront();
                        hostForm.Activate();
                    }
                    catch { }
                    if (!IsBackendHealthy())
                    {
                        showEmergencyNotice("ASHOKA CABLE TV PLAYOUT\r\nStarting Broadcast Engine...");
                    }
                }

                // 1. Start local offline HTTP backend in parallel with zero blocking UI text
                ThreadPool.QueueUserWorkItem(delegate(object state)
                {
                    bool up = EnsureBackendRunning(exeDir);
                    try
                    {
                        if (!hostForm.IsDisposed)
                        {
                            hostForm.BeginInvoke((Action)delegate()
                            {
                                backendIsUp = up;
                                backendCheckDone = true;
                                tryNavigate();
                            });
                        }
                    }
                    catch { }
                });

                // 2. Initialize WebView2 immediately on the STA UI thread with isolated per-display UserDataFolder
                // so Studio & 2nd Display run in 100% separate Chromium Browser/GPU/Renderer processes with zero UI hang or mutual stutter
                string initialBrowserFolder = FindLocalWebView2Folder();
                string primaryUserDataDir = _isOutputMode
                    ? Path.Combine(exeDir, "webview_data_display_" + _displayIndex)
                    : Path.Combine(exeDir, "webview_data");
                startWebViewOnSta(initialBrowserFolder, primaryUserDataDir, true);
            };

            hostForm.FormClosing += delegate(object sender, FormClosingEventArgs e)
            {
                try { navRetryTimer.Stop(); navRetryTimer.Dispose(); } catch { }
                try { paintWatchdogTimer.Stop(); paintWatchdogTimer.Dispose(); } catch { }
                try { keepAwakeTimer.Stop(); keepAwakeTimer.Dispose(); } catch { }
                if (backendWatchdogTimer != null)
                {
                    try { backendWatchdogTimer.Stop(); backendWatchdogTimer.Dispose(); } catch { }
                }
                RestoreWindowsSleep();
                if (!_isOutputMode && !skipBackendShutdownOnClose)
                {
                    ShutdownChildOutputsAndBackend();
                }
            };

            Application.Run(hostForm);
        }

        private static void EnablePerMonitorDpi()
        {
            try
            {
                if (!SetProcessDpiAwarenessContext(new IntPtr(-4)))
                {
                    SetProcessDpiAwarenessContext(new IntPtr(-3));
                }
            }
            catch
            {
                try { SetProcessDPIAware(); } catch { }
            }
        }

        private static void EnableDarkTitleBar(Form form)
        {
            try
            {
                int useDark = 1;
                // DWMWA_USE_IMMERSIVE_DARK_MODE = 20 (Win11 / Win10 20H1+), 19 (older Win10)
                if (DwmSetWindowAttribute(form.Handle, 20, ref useDark, 4) != 0)
                {
                    DwmSetWindowAttribute(form.Handle, 19, ref useDark, 4);
                }
            }
            catch { }
        }

        private static void ParseArguments(string[] args)
        {
            if (args == null) return;
            for (int i = 0; i < args.Length; i++)
            {
                string raw = args[i] ?? "";
                string lower = raw.ToLowerInvariant();
                if (lower == "--output")
                {
                    _isOutputMode = true;
                }
                else if (lower == "--safe-gpu")
                {
                    _safeGpuMode = true;
                }
                else if (lower.StartsWith("--display="))
                {
                    int parsed;
                    if (int.TryParse(raw.Substring(10), out parsed) && parsed >= 1 && parsed <= 8)
                    {
                        _displayIndex = parsed;
                    }
                }
                else if (lower.StartsWith("--fit="))
                {
                    string f = raw.Substring(6).Trim().ToLowerInvariant();
                    _fitMode = (f == "contain") ? "contain" : "fill";
                }
                else if (lower.StartsWith("--clean="))
                {
                    string c = raw.Substring(8).Trim().ToLowerInvariant();
                    _cleanFlag = (c == "1" || c == "true") ? "1" : "0";
                }
                else if (lower.StartsWith("--left="))
                {
                    int v;
                    if (int.TryParse(raw.Substring(7), out v)) { _argLeft = v; _hasExplicitBounds = true; }
                }
                else if (lower.StartsWith("--top="))
                {
                    int v;
                    if (int.TryParse(raw.Substring(6), out v)) { _argTop = v; _hasExplicitBounds = true; }
                }
                else if (lower.StartsWith("--width="))
                {
                    int v;
                    if (int.TryParse(raw.Substring(8), out v) && v > 0) { _argWidth = v; _hasExplicitBounds = true; }
                }
                else if (lower.StartsWith("--height="))
                {
                    int v;
                    if (int.TryParse(raw.Substring(9), out v) && v > 0) { _argHeight = v; _hasExplicitBounds = true; }
                }
            }
        }

        private static bool FocusExistingStudioWindow()
        {
            try
            {
                IntPtr hWnd = FindWindow(null, StudioTitle);
                if (hWnd == IntPtr.Zero || !IsWindowVisible(hWnd))
                {
                    hWnd = IntPtr.Zero;
                    Process self = Process.GetCurrentProcess();
                    Process[] procs = Process.GetProcessesByName(self.ProcessName);
                    for (int i = 0; i < procs.Length; i++)
                    {
                        if (procs[i].Id == self.Id) continue;
                        if (procs[i].MainWindowHandle != IntPtr.Zero &&
                            IsWindowVisible(procs[i].MainWindowHandle) &&
                            procs[i].MainWindowTitle.IndexOf("DISPLAY", StringComparison.OrdinalIgnoreCase) < 0)
                        {
                            hWnd = procs[i].MainWindowHandle;
                            break;
                        }
                    }
                }
                if (hWnd != IntPtr.Zero && IsWindowVisible(hWnd))
                {
                    ShowWindow(hWnd, 9);
                    ShowWindow(hWnd, 3);
                    SetForegroundWindow(hWnd);
                    return true;
                }
            }
            catch { }
            return false;
        }

        private static void KillStaleHeadlessStudioProcesses()
        {
            try
            {
                Process self = Process.GetCurrentProcess();
                Process[] procs = Process.GetProcessesByName(self.ProcessName);
                for (int i = 0; i < procs.Length; i++)
                {
                    if (procs[i].Id == self.Id) continue;
                    try
                    {
                        IntPtr mw = procs[i].MainWindowHandle;
                        if (mw == IntPtr.Zero || !IsWindowVisible(mw))
                        {
                            procs[i].Kill();
                            procs[i].WaitForExit(1000);
                        }
                    }
                    catch { }
                }
            }
            catch { }
        }

        private static bool IsBackendHealthy()
        {
            try
            {
                HttpWebRequest req = (HttpWebRequest)WebRequest.Create(BackendHealthUrl);
                req.Method = "GET";
                req.Timeout = 400;
                req.ReadWriteTimeout = 400;
                using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                {
                    return ((int)resp.StatusCode >= 200 && (int)resp.StatusCode < 300);
                }
            }
            catch
            {
                return false;
            }
        }

        private static bool EnsureBackendRunning(string exeDir)
        {
            if (IsBackendHealthy()) return true;

            string backendScript = Path.Combine(Path.Combine(exeDir, "app"), "offline_backend.ps1");
            if (!File.Exists(backendScript)) return false;

            try
            {
                string psExe = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), "WindowsPowerShell\\v1.0\\powershell.exe");
                if (!File.Exists(psExe)) psExe = "powershell.exe";

                ProcessStartInfo psi = new ProcessStartInfo();
                psi.FileName = psExe;
                psi.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \"" + backendScript + "\"";
                psi.WorkingDirectory = exeDir;
                psi.UseShellExecute = false;
                psi.CreateNoWindow = true;
                psi.WindowStyle = ProcessWindowStyle.Hidden;

                Process proc = Process.Start(psi);
                // Wait up to 18s (50ms intervals) on slow Core i3 / antivirus-scanned cold boots;
                // returns in <50ms once AshokaBackendServer DLL is precompiled.
                for (int i = 0; i < 360; i++)
                {
                    Thread.Sleep(50);
                    if (IsBackendHealthy()) return true;
                    if (proc != null && proc.HasExited && IsBackendHealthy()) return true;
                }
            }
            catch { }

            return IsBackendHealthy();
        }

        private static string BuildTargetUrl(string exeDir, bool backendUp)
        {
            // Always serve over local HTTP loopback so Vite ES modules, /api/*, and media streaming never hit file:// CORS black screens
            if (_isOutputMode)
            {
                return "http://127.0.0.1:38550/?output=true&kiosk=1&display=" + _displayIndex + "&fit=" + _fitMode + "&clean=" + _cleanFlag;
            }
            return "http://127.0.0.1:38550/?desktop=1";
        }

        private static Rectangle ResolveOutputBounds()
        {
            try
            {
                Screen[] screens = Screen.AllScreens;
                if (screens != null && screens.Length > 0)
                {
                    int idx = Math.Max(0, Math.Min(screens.Length - 1, _displayIndex - 1));
                    return screens[idx].Bounds;
                }
            }
            catch { }

            if (_hasExplicitBounds && _argWidth > 0 && _argHeight > 0)
            {
                return new Rectangle(_argLeft, _argTop, _argWidth, _argHeight);
            }
            return new Rectangle(0, 0, 1920, 1080);
        }

        private sealed class NonActivatingOutputForm : Form
        {
            protected override bool ShowWithoutActivation
            {
                get { return true; }
            }
        }

        private static Form CreateHostForm(string exeDir)
        {
            Form form = _isOutputMode ? (Form)new NonActivatingOutputForm() : new Form();
            try
            {
                string icoPath = Path.Combine(Path.Combine(Path.Combine(exeDir, "app"), "assets"), "ashoka-icon.ico");
                if (File.Exists(icoPath))
                {
                    form.Icon = new Icon(icoPath);
                }
                else
                {
                    form.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
                }
            }
            catch { }

            if (_isOutputMode)
            {
                Rectangle bounds = ResolveOutputBounds();
                form.Text = "ASHOKA DISPLAY " + _displayIndex + " OUTPUT";
                form.FormBorderStyle = FormBorderStyle.None;
                form.StartPosition = FormStartPosition.Manual;
                form.Bounds = bounds;
                form.BackColor = Color.Black;
                form.ShowInTaskbar = true;
            }
            else
            {
                form.Text = StudioTitle;
                form.MinimumSize = new Size(1024, 640);
                form.StartPosition = FormStartPosition.CenterScreen;
                form.WindowState = FormWindowState.Maximized;
                form.BackColor = Color.FromArgb(6, 8, 14);
                EnableDarkTitleBar(form);
            }

            return form;
        }

        private static string FindLocalWebView2Folder()
        {
            try
            {
                string ver = CoreWebView2Environment.GetAvailableBrowserVersionString(null);
                if (!string.IsNullOrEmpty(ver)) return null;
            }
            catch { }

            string[] roots = new string[]
            {
                Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
                Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData)
            };

            string[] subNames = new string[]
            {
                "Microsoft\\EdgeWebView\\Application",
                "Microsoft\\EdgeCore"
            };

            for (int s = 0; s < subNames.Length; s++)
            {
                for (int r = 0; r < roots.Length; r++)
                {
                    if (string.IsNullOrEmpty(roots[r])) continue;
                    string appRoot = Path.Combine(roots[r], subNames[s]);
                    if (!Directory.Exists(appRoot)) continue;
                    try
                    {
                        string[] dirs = Directory.GetDirectories(appRoot);
                        for (int d = dirs.Length - 1; d >= 0; d--)
                        {
                            if (File.Exists(Path.Combine(dirs[d], "msedgewebview2.exe")))
                            {
                                return dirs[d];
                            }
                        }
                    }
                    catch { }
                }
            }
            return null;
        }

        private static bool IsProcessElevated()
        {
            try
            {
                using (WindowsIdentity id = WindowsIdentity.GetCurrent())
                {
                    WindowsPrincipal principal = new WindowsPrincipal(id);
                    return principal.IsInRole(WindowsBuiltInRole.Administrator);
                }
            }
            catch
            {
                return false;
            }
        }

        private static string InstallWebView2Bootstrapper()
        {
            try
            {
                if (!IsProcessElevated())
                {
                    return FindLocalWebView2Folder();
                }
                ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072 | SecurityProtocolType.Tls11 | SecurityProtocolType.Tls;
                string setupPath = Path.Combine(Path.GetTempPath(), "AshokaWebView2Setup.exe");
                using (WebClient wc = new WebClient())
                {
                    wc.DownloadFile(WebView2BootstrapperUrl, setupPath);
                }
                if (File.Exists(setupPath))
                {
                    ProcessStartInfo psi = new ProcessStartInfo();
                    psi.FileName = setupPath;
                    psi.Arguments = "/silent /install";
                    psi.UseShellExecute = false;
                    psi.CreateNoWindow = true;
                    Process p = Process.Start(psi);
                    if (p != null)
                    {
                        p.WaitForExit(120000);
                    }
                    try { File.Delete(setupPath); } catch { }
                }
            }
            catch { }

            return FindLocalWebView2Folder();
        }

        private static bool TryLaunchStandaloneWindowFallback(string targetUrl)
        {
            string exeDir = Path.GetDirectoryName(Application.ExecutablePath);
            string profileDir = Path.Combine(exeDir ?? Path.GetTempPath(), _isOutputMode ? ("profile_out_" + _displayIndex) : "profile");
            try { Directory.CreateDirectory(profileDir); } catch { }

            string pfX86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
            string pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            string localApp = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string[] candidates = new string[]
            {
                Path.Combine(pf, "Google\\Chrome\\Application\\chrome.exe"),
                Path.Combine(pfX86, "Google\\Chrome\\Application\\chrome.exe"),
                Path.Combine(localApp, "Google\\Chrome\\Application\\chrome.exe"),
                Path.Combine(pfX86, "Microsoft\\Edge\\Application\\msedge.exe"),
                Path.Combine(pf, "Microsoft\\Edge\\Application\\msedge.exe"),
                Path.Combine(localApp, "Microsoft\\Edge\\Application\\msedge.exe")
            };

            for (int i = 0; i < candidates.Length; i++)
            {
                if (string.IsNullOrEmpty(candidates[i]) || !File.Exists(candidates[i])) continue;
                try
                {
                    ProcessStartInfo psi = new ProcessStartInfo();
                    psi.FileName = candidates[i];
                    string gpuArgs = " --enable-accelerated-video-decode --enable-features=PlatformHEVCDecoderSupport,MediaFoundationD3D11VideoCapture --disable-features=CalculateNativeWinOcclusion,IntensiveWakeUpThrottling --disable-hang-monitor --disable-ipc-flooding-protection --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows";
                    if (_safeGpuMode)
                    {
                        gpuArgs = gpuArgs + " --disable-gpu-compositing --disable-direct-composition";
                    }
                    if (_isOutputMode)
                    {
                        Rectangle r = ResolveOutputBounds();
                        psi.Arguments = "--new-window --user-data-dir=\"" + profileDir + "\" --kiosk \"" + targetUrl + "\" --window-position=" + r.X + "," + r.Y + " --window-size=" + r.Width + "," + r.Height + " --no-first-run --no-default-browser-check --autoplay-policy=no-user-gesture-required" + gpuArgs;
                    }
                    else
                    {
                        psi.Arguments = "--new-window --user-data-dir=\"" + profileDir + "\" --app=\"" + targetUrl + "\" --start-maximized --no-first-run --no-default-browser-check --autoplay-policy=no-user-gesture-required" + gpuArgs;
                    }
                    psi.UseShellExecute = false;
                    Process p = Process.Start(psi);
                    if (p != null) return true;
                }
                catch { }
            }
            return false;
        }

        private static void LaunchOutputChildFromUri(string uri)
        {
            try
            {
                int d = 2;
                string f = "fill";
                string c = "0";
                string q = "";
                int qIdx = uri.IndexOf('?');
                if (qIdx >= 0) q = uri.Substring(qIdx + 1);
                string[] parts = q.Split('&');
                for (int i = 0; i < parts.Length; i++)
                {
                    string[] kv = parts[i].Split('=');
                    if (kv.Length != 2) continue;
                    string k = kv[0].Trim().ToLowerInvariant();
                    string v = kv[1].Trim().ToLowerInvariant();
                    if (k == "display")
                    {
                        int dv;
                        if (int.TryParse(v, out dv) && dv >= 1 && dv <= 8) d = dv;
                    }
                    else if (k == "fit")
                    {
                        f = (v == "contain") ? "contain" : "fill";
                    }
                    else if (k == "clean")
                    {
                        c = (v == "1" || v == "true") ? "1" : "0";
                    }
                }

                LaunchOutputChildDirect(d, f, c == "1");
            }
            catch { }
        }

        private static bool LaunchOutputChildDirect(int displayIndex, string fitMode, bool cleanMode)
        {
            try
            {
                int safeDisplay = Math.Max(1, Math.Min(8, displayIndex));
                string safeFit = string.Equals(fitMode, "contain", StringComparison.OrdinalIgnoreCase) ? "contain" : "fill";
                string safeClean = cleanMode ? "1" : "0";

                // Close any existing --output child instance so Display 2 refreshes cleanly without duplicate windows
                try
                {
                    Process self = Process.GetCurrentProcess();
                    Process[] peers = Process.GetProcessesByName(self.ProcessName);
                    for (int i = 0; i < peers.Length; i++)
                    {
                        if (peers[i].Id != self.Id)
                        {
                            try { peers[i].Kill(); } catch { }
                        }
                    }
                }
                catch { }

                Rectangle targetRect = new Rectangle(0, 0, 1920, 1080);
                try
                {
                    Screen[] screens = Screen.AllScreens;
                    if (screens != null && screens.Length > 0)
                    {
                        int sIdx = Math.Max(0, Math.Min(screens.Length - 1, safeDisplay - 1));
                        targetRect = screens[sIdx].Bounds;
                    }
                }
                catch { }

                ProcessStartInfo psi = new ProcessStartInfo();
                psi.FileName = Application.ExecutablePath;
                psi.Arguments =
                    (_safeGpuMode ? "--safe-gpu " : "") +
                    "--output --display=" + safeDisplay +
                    " --fit=" + safeFit +
                    " --clean=" + safeClean +
                    " --left=" + targetRect.X +
                    " --top=" + targetRect.Y +
                    " --width=" + targetRect.Width +
                    " --height=" + targetRect.Height;
                psi.WorkingDirectory = Path.GetDirectoryName(Application.ExecutablePath);
                psi.UseShellExecute = false;
                Process started = Process.Start(psi);
                return started != null;
            }
            catch
            {
                return false;
            }
        }

        private static string HandleForegroundPickFiles(Form owner, string reqId, string kind)
        {
            try
            {
                using (OpenFileDialog ofd = new OpenFileDialog())
                {
                    ofd.Title = "Select Broadcast Media Files";
                    ofd.Multiselect = true;
                    ofd.RestoreDirectory = true;
                    ofd.CheckFileExists = true;
                    if (string.Equals(kind, "cg", StringComparison.OrdinalIgnoreCase) || string.Equals(kind, "all", StringComparison.OrdinalIgnoreCase))
                        ofd.Filter = "Broadcast Media & Images|*.mp4;*.mkv;*.avi;*.mpg;*.mpeg;*.mov;*.ts;*.m2ts;*.mts;*.vob;*.wmv;*.flv;*.f4v;*.asf;*.webm;*.m4v;*.dat;*.3gp;*.3g2;*.mxf;*.dv;*.divx;*.xvid;*.rm;*.rmvb;*.ogv;*.ogg;*.wtv;*.hevc;*.h265;*.h264;*.265;*.264;*.avchd;*.swf;*.png;*.jpg;*.jpeg;*.gif;*.webp;*.bmp|All Files|*.*";
                    else
                        ofd.Filter = "All Broadcast Video (VLC / FFmpeg) & SWF|*.mp4;*.mkv;*.avi;*.mpg;*.mpeg;*.mov;*.ts;*.m2ts;*.mts;*.vob;*.wmv;*.flv;*.f4v;*.asf;*.webm;*.m4v;*.dat;*.3gp;*.3g2;*.mxf;*.dv;*.divx;*.xvid;*.rm;*.rmvb;*.ogv;*.ogg;*.wtv;*.dvr-ms;*.hevc;*.h265;*.h264;*.265;*.264;*.avchd;*.tod;*.mod;*.trp;*.tp;*.evo;*.amv;*.nut;*.y4m;*.swf|All Files|*.*";

                    if (ofd.ShowDialog(owner) != DialogResult.OK || ofd.FileNames == null || ofd.FileNames.Length == 0)
                    {
                        return "{\"type\":\"ASHOKA_NATIVE_PICK_RESULT\",\"requestId\":\"" + JsonEscape(reqId) + "\",\"ok\":true,\"cancelled\":true,\"files\":[]}";
                    }

                    List<string> paths = new List<string>(ofd.FileNames);
                    paths.Sort(CompareNatural);
                    string registeredJson = RegisterPathsWithLocalBackend(paths, "");
                    if (!string.IsNullOrEmpty(registeredJson))
                    {
                        return "{\"type\":\"ASHOKA_NATIVE_PICK_RESULT\",\"requestId\":\"" + JsonEscape(reqId) + "\",\"ok\":true,\"cancelled\":false,\"payload\":" + registeredJson + "}";
                    }
                    return "{\"type\":\"ASHOKA_NATIVE_PICK_RESULT\",\"requestId\":\"" + JsonEscape(reqId) + "\",\"ok\":false,\"cancelled\":false,\"files\":[]}";
                }
            }
            catch
            {
                return "{\"type\":\"ASHOKA_NATIVE_PICK_RESULT\",\"requestId\":\"" + JsonEscape(reqId) + "\",\"ok\":false,\"cancelled\":false,\"files\":[]}";
            }
        }

        private static string HandleForegroundPickFolder(Form owner, string reqId, string kind)
        {
            try
            {
                using (FolderBrowserDialog fbd = new FolderBrowserDialog())
                {
                    fbd.Description = "Select Broadcast Media Folder (Videos & Subfolders)";
                    fbd.ShowNewFolderButton = false;
                    if (fbd.ShowDialog(owner) != DialogResult.OK || string.IsNullOrWhiteSpace(fbd.SelectedPath) || !Directory.Exists(fbd.SelectedPath))
                    {
                        return "{\"type\":\"ASHOKA_NATIVE_PICK_RESULT\",\"requestId\":\"" + JsonEscape(reqId) + "\",\"ok\":true,\"cancelled\":true,\"files\":[]}";
                    }

                    string folderPath = fbd.SelectedPath;
                    string folderName = Path.GetFileName(folderPath.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar));
                    if (string.IsNullOrEmpty(folderName)) folderName = folderPath;

                    bool allowImages = string.Equals(kind, "cg", StringComparison.OrdinalIgnoreCase) || string.Equals(kind, "all", StringComparison.OrdinalIgnoreCase);
                    List<string> discovered = new List<string>();
                    CollectSupportedFilesRecursive(folderPath, allowImages, discovered, 10000);
                    discovered.Sort(CompareNatural);

                    string registeredJson = RegisterPathsWithLocalBackend(discovered, folderName);
                    if (!string.IsNullOrEmpty(registeredJson))
                    {
                        return "{\"type\":\"ASHOKA_NATIVE_PICK_RESULT\",\"requestId\":\"" + JsonEscape(reqId) + "\",\"ok\":true,\"cancelled\":false,\"folderName\":\"" + JsonEscape(folderName) + "\",\"folderPath\":\"" + JsonEscape(folderPath) + "\",\"payload\":" + registeredJson + "}";
                    }
                    return "{\"type\":\"ASHOKA_NATIVE_PICK_RESULT\",\"requestId\":\"" + JsonEscape(reqId) + "\",\"ok\":false,\"cancelled\":false,\"files\":[]}";
                }
            }
            catch
            {
                return "{\"type\":\"ASHOKA_NATIVE_PICK_RESULT\",\"requestId\":\"" + JsonEscape(reqId) + "\",\"ok\":false,\"cancelled\":false,\"files\":[]}";
            }
        }

        private static void CollectSupportedFilesRecursive(string dir, bool allowImages, List<string> results, int maxFiles)
        {
            if (results.Count >= maxFiles) return;
            try
            {
                string[] files = Directory.GetFiles(dir);
                for (int i = 0; i < files.Length && results.Count < maxFiles; i++)
                {
                    if (IsSupportedMediaPath(files[i], allowImages))
                    {
                        results.Add(files[i]);
                    }
                }
            }
            catch { }

            try
            {
                string[] subDirs = Directory.GetDirectories(dir);
                Array.Sort(subDirs, CompareNatural);
                for (int i = 0; i < subDirs.Length && results.Count < maxFiles; i++)
                {
                    CollectSupportedFilesRecursive(subDirs[i], allowImages, results, maxFiles);
                }
            }
            catch { }
        }

        private static bool IsSupportedMediaPath(string path, bool allowImages)
        {
            string ext = Path.GetExtension(path);
            if (string.IsNullOrEmpty(ext)) return false;
            ext = ext.TrimStart('.').ToLowerInvariant();
            if (ext == "mp4" || ext == "mkv" || ext == "avi" || ext == "mpg" || ext == "mpeg" ||
                ext == "mov" || ext == "ts" || ext == "m2ts" || ext == "mts" || ext == "vob" ||
                ext == "wmv" || ext == "flv" || ext == "webm" || ext == "m4v" || ext == "dat" ||
                ext == "3gp" || ext == "mxf" || ext == "swf")
            {
                return true;
            }
            if (allowImages && (ext == "png" || ext == "jpg" || ext == "jpeg" || ext == "gif" || ext == "webp" || ext == "bmp"))
            {
                return true;
            }
            return false;
        }

        private static int CompareNatural(string a, string b)
        {
            string sa = a ?? "";
            string sb = b ?? "";
            int ia = 0, ib = 0;
            while (ia < sa.Length && ib < sb.Length)
            {
                if (char.IsDigit(sa[ia]) && char.IsDigit(sb[ib]))
                {
                    int startA = ia;
                    while (ia < sa.Length && char.IsDigit(sa[ia])) ia++;
                    int startB = ib;
                    while (ib < sb.Length && char.IsDigit(sb[ib])) ib++;
                    string numA = sa.Substring(startA, ia - startA).TrimStart('0');
                    string numB = sb.Substring(startB, ib - startB).TrimStart('0');
                    if (numA.Length != numB.Length) return numA.Length.CompareTo(numB.Length);
                    int cmpNum = string.CompareOrdinal(numA, numB);
                    if (cmpNum != 0) return cmpNum;
                }
                else
                {
                    char ca = char.ToLowerInvariant(sa[ia]);
                    char cb = char.ToLowerInvariant(sb[ib]);
                    if (ca != cb) return ca.CompareTo(cb);
                    ia++;
                    ib++;
                }
            }
            return (sa.Length - ia).CompareTo(sb.Length - ib);
        }

        private static string RegisterPathsWithLocalBackend(List<string> paths, string folderName)
        {
            try
            {
                StringBuilder body = new StringBuilder();
                body.Append("{\"folderName\":\"");
                body.Append(JsonEscape(folderName ?? ""));
                body.Append("\",\"paths\":[");
                for (int i = 0; i < paths.Count; i++)
                {
                    if (i > 0) body.Append(",");
                    body.Append("\"");
                    body.Append(JsonEscape(paths[i]));
                    body.Append("\"");
                }
                body.Append("]}");

                byte[] payloadBytes = Encoding.UTF8.GetBytes(body.ToString());
                HttpWebRequest req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:38550/api/media/register-local");
                req.Method = "POST";
                req.ContentType = "application/json; charset=utf-8";
                req.Timeout = 15000;
                req.ReadWriteTimeout = 15000;
                req.ContentLength = payloadBytes.Length;
                using (Stream reqStream = req.GetRequestStream())
                {
                    reqStream.Write(payloadBytes, 0, payloadBytes.Length);
                }
                using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                using (StreamReader sr = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
                {
                    return sr.ReadToEnd();
                }
            }
            catch
            {
                return null;
            }
        }

        private static string ExtractJsonString(string json, string key)
        {
            if (string.IsNullOrEmpty(json) || string.IsNullOrEmpty(key)) return "";
            Match m = Regex.Match(json, "\"" + Regex.Escape(key) + "\"\\s*:\\s*\"((?:\\\\.|[^\"\\\\])*)\"");
            if (!m.Success) return "";
            return m.Groups[1].Value.Replace("\\\"", "\"").Replace("\\\\", "\\");
        }

        private static int ExtractJsonInt(string json, string key, int fallback)
        {
            if (string.IsNullOrEmpty(json) || string.IsNullOrEmpty(key)) return fallback;
            Match m = Regex.Match(json, "\"" + Regex.Escape(key) + "\"\\s*:\\s*(-?\\d+)");
            if (!m.Success) return fallback;
            int val;
            return int.TryParse(m.Groups[1].Value, out val) ? val : fallback;
        }

        private static bool ExtractJsonBool(string json, string key, bool fallback)
        {
            if (string.IsNullOrEmpty(json) || string.IsNullOrEmpty(key)) return fallback;
            Match m = Regex.Match(json, "\"" + Regex.Escape(key) + "\"\\s*:\\s*(true|false)", RegexOptions.IgnoreCase);
            if (!m.Success) return fallback;
            return string.Equals(m.Groups[1].Value, "true", StringComparison.OrdinalIgnoreCase);
        }

        private static string JsonEscape(string s)
        {
            if (string.IsNullOrEmpty(s)) return "";
            return s.Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\r", "\\r").Replace("\n", "\\n");
        }

        private static void ShutdownChildOutputsAndBackend()
        {
            try
            {
                Process self = Process.GetCurrentProcess();
                Process[] peers = Process.GetProcessesByName(self.ProcessName);
                for (int i = 0; i < peers.Length; i++)
                {
                    if (peers[i].Id != self.Id)
                    {
                        try { peers[i].Kill(); } catch { }
                    }
                }
            }
            catch { }

            try
            {
                HttpWebRequest req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:38550/api/app/exit");
                req.Method = "POST";
                req.Timeout = 400;
                req.ReadWriteTimeout = 400;
                req.ContentLength = 0;
                using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse()) { }
            }
            catch { }
        }
    }
}
