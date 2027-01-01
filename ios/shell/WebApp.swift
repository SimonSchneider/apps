// The web app at its own address, filling the screen as it does when it's on the
// Home Screen. What's around it is the same for every app: the web view, where
// links lead, files that the web app saves, and what to do without a connection.
// An app adds its name, its address and what it may do in Apple Health.
import SwiftUI
import WebKit

struct WebApp: UIViewRepresentable {
    /// Where the web app is, such as workout.example.com. Info.plist names it as
    /// an app-bound domain too, as only those may have a service worker, which
    /// is what starts the web app without a connection.
    let host: String

    func makeCoordinator() -> Shell { Shell(host: host) }

    func makeUIView(context: Context) -> WKWebView {
        let shell = context.coordinator
        let configuration = WKWebViewConfiguration()
        configuration.limitsNavigationsToAppBoundDomains = true
        configuration.userContentController.addScriptMessageHandler(shell.health, contentWorld: .page, name: "health")
        let view = WKWebView(frame: .zero, configuration: configuration)
        view.navigationDelegate = shell
        view.uiDelegate = shell
        view.allowsBackForwardNavigationGestures = true
        // The web app keeps clear of the notch and the home indicator by itself.
        view.scrollView.contentInsetAdjustmentBehavior = .never
        // Until the page has drawn, what's behind the web view shows.
        view.isOpaque = false
        view.backgroundColor = .clear
        view.scrollView.backgroundColor = .clear
        #if DEBUG
        view.isInspectable = true
        #endif
        shell.open(in: view)
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {}
}

@MainActor
final class Shell: NSObject, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    let host: String
    let health: HealthBridge
    private weak var view: WKWebView?
    /// Where the file that the web app is saving goes for a moment.
    private var saving: URL?

    init(host: String) {
        self.host = host
        health = HealthBridge(host: host)
    }

    func open(in view: WKWebView) {
        self.view = view
        guard let url = URL(string: "https://\(host)/") else { return }
        view.load(URLRequest(url: url))
    }

    private func isOwn(_ url: URL?) -> Bool {
        guard let url else { return false }
        return url.host == host || url.scheme == "blob" || url.scheme == "about"
    }

    // Other sites open in the browser, so the web view only ever has the web app.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        if action.shouldPerformDownload { return .download }
        if action.targetFrame?.isMainFrame != false, !isOwn(action.request.url) {
            if let url = action.request.url, url.scheme == "https" || url.scheme == "http" { _ = await UIApplication.shared.open(url) }
            return .cancel
        }
        return .allow
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url, url.scheme == "https" || url.scheme == "http" { UIApplication.shared.open(url) }
        return nil
    }

    // Without a connection the service worker answers. Before it's there, such as
    // the first time, there's nothing to show, so it's tried again.
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        let error = error as NSError
        guard error.domain == NSURLErrorDomain, error.code != NSURLErrorCancelled else { return }
        Task { [weak self] in
            try? await Task.sleep(for: .seconds(3))
            guard let self, let view = self.view, !view.isLoading else { return }
            self.open(in: view)
        }
    }

    // iOS ends the page's process when it needs the memory.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.reload()
    }

    // A file that the web app saves, such as a backup, is handed to the share
    // sheet, which has "Save to Files".
    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String) async -> URL? {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        saving = folder.appendingPathComponent(suggestedFilename)
        return saving
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard let saving, let view else { return }
        let sheet = UIActivityViewController(activityItems: [saving], applicationActivities: nil)
        sheet.popoverPresentationController?.sourceView = view
        view.window?.rootViewController?.present(sheet, animated: true)
    }
}
