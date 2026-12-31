import UIKit
import Capacitor
import WebKit
import UserNotifications

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        let portal = PortalViewController()
        // Opened by tapping a notification while it was closed: the phone tells it here, before the portal is there to listen
        portal.first = connectionOptions.notificationResponse?.notification.request.content.userInfo["url"] as? String
        // The page's own colour: it shows around the keyboard's round corners
        window?.backgroundColor = UIColor(red: 0xf1 / 255, green: 0xf4 / 255, blue: 0xfc / 255, alpha: 1)
        window?.rootViewController = portal
        window?.makeKeyAndVisible()

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}

/// The portal's page: swiping from the edge goes back, as in any iPhone app
class PortalViewController: CAPBridgeViewController, UIScrollViewDelegate {
    private var loads: LoadDelegate?
    /// The page to open instead of the portal's first one
    var first: String?

    override func viewDidLoad() {
        super.viewDidLoad()
        if let first = first, first.hasPrefix("/"), !first.hasPrefix("//"),
           let portal = bridge?.config.serverURL, let url = URL(string: first, relativeTo: portal) {
            webView?.load(URLRequest(url: url.absoluteURL))
        }

        // A tap on the clock goes to the top. The portal scrolls inside its page, where the phone can't, so it's told instead:
        // this strip is the one thing on the screen that can be scrolled to its top
        let strip = UIScrollView(frame: CGRect(x: 0, y: 0, width: view.bounds.width, height: 1))
        strip.contentSize = CGSize(width: view.bounds.width, height: 3)
        strip.contentOffset = CGPoint(x: 0, y: 1)
        strip.contentInsetAdjustmentBehavior = .never
        strip.isAccessibilityElement = false
        strip.delegate = self
        view.addSubview(strip)
        view.sendSubviewToBack(strip)
        webView?.scrollView.scrollsToTop = false
    }

    func scrollViewShouldScrollToTop(_ scrollView: UIScrollView) -> Bool {
        bridge?.triggerWindowJSEvent(eventName: "statusTap")
        return false
    }

    override func capacitorDidLoad() {
        webView?.allowsBackForwardNavigationGestures = true
        guard let webView = webView, let capacitor = webView.navigationDelegate as? (NSObject & WKNavigationDelegate) else { return }
        let mine = LoadDelegate(capacitor, offline: bridge?.config.errorPathURL)
        loads = mine
        webView.navigationDelegate = mine
    }
}

/// Capacitor shows the offline page after every load that fails, also one that was only given up because another
/// began (a second tap, a link that opens in Safari). Those are let through. The offline page is told which page it stands for.
class LoadDelegate: NSObject, WKNavigationDelegate {
    private let capacitor: NSObject & WKNavigationDelegate

    private let offline: URL?

    init(_ capacitor: NSObject & WKNavigationDelegate, offline: URL?) { self.capacitor = capacitor; self.offline = offline }

    override func responds(to selector: Selector!) -> Bool { super.responds(to: selector) || capacitor.responds(to: selector) }
    override func forwardingTarget(for selector: Selector!) -> Any? { capacitor.responds(to: selector) ? capacitor : nil }

    private func givenUp(_ error: Error) -> Bool {
        let e = error as NSError
        return (e.domain == NSURLErrorDomain && e.code == NSURLErrorCancelled) || (e.domain == "WebKitErrorDomain" && e.code == 102)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if !givenUp(error) { capacitor.webView?(webView, didFail: navigation, withError: error) }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if givenUp(error) { return }
        capacitor.webView?(webView, didFailProvisionalNavigation: navigation, withError: error)
        guard let offline = offline, let failed = (error as NSError).userInfo[NSURLErrorFailingURLErrorKey] as? URL,
              failed.scheme?.hasPrefix("http") == true, var page = URLComponents(url: offline, resolvingAgainstBaseURL: false) else { return }
        page.fragment = failed.path.isEmpty ? "/" : failed.path + (failed.query.map { "?" + $0 } ?? "")
        if let url = page.url { webView.load(URLRequest(url: url)) }
    }
}
