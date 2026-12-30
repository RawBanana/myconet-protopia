import UIKit
import Capacitor
import WebKit

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        window?.rootViewController = PortalViewController()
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
class PortalViewController: CAPBridgeViewController {
    private var loads: LoadDelegate?

    override func capacitorDidLoad() {
        webView?.allowsBackForwardNavigationGestures = true
        guard let webView = webView, let capacitor = webView.navigationDelegate as? (NSObject & WKNavigationDelegate) else { return }
        let mine = LoadDelegate(capacitor)
        loads = mine
        webView.navigationDelegate = mine
    }
}

/// Capacitor shows the offline page after every load that fails, also one that was only given up because another
/// began (a second tap, a link that opens in Safari). Those are let through; everything else stays Capacitor's.
class LoadDelegate: NSObject, WKNavigationDelegate {
    private let capacitor: NSObject & WKNavigationDelegate

    init(_ capacitor: NSObject & WKNavigationDelegate) { self.capacitor = capacitor }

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
        if !givenUp(error) { capacitor.webView?(webView, didFailProvisionalNavigation: navigation, withError: error) }
    }
}
