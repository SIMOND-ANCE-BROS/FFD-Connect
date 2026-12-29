import UIKit
// TEMPORARY (#1509): which window decides the time's colour once a keyboard opened.
let env = ProcessInfo.processInfo.environment
let variant = env["VARIANT"] ?? "base"
func say(_ s: String) { print("[\(variant)] " + s); fflush(stdout) }

class VC: UIViewController {
  let field = UITextField(frame: CGRect(x: 40, y: 300, width: 250, height: 44))
  override var preferredStatusBarStyle: UIStatusBarStyle { .darkContent }
  override func viewDidLoad() {
    view.backgroundColor = .white
    field.borderStyle = .roundedRect
    if env["TOOLBAR"] != nil { field.inputAccessoryView = UIView(frame: CGRect(x: 0, y: 0, width: 10, height: 44)) }
    view.addSubview(field)
  }
}

@main class App: UIResponder, UIApplicationDelegate {
  var window: UIWindow?
  let vc = VC()
  var scene: UIWindowScene { UIApplication.shared.connectedScenes.first as! UIWindowScene }
  func application(_ a: UIApplication, didFinishLaunchingWithOptions o: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
    window = UIWindow(frame: UIScreen.main.bounds)
    window!.rootViewController = vc
    window!.makeKeyAndVisible()
    if variant == "adopt" { // same thing on every window, as soon as it shows
      NotificationCenter.default.addObserver(forName: UIWindow.didBecomeVisibleNotification, object: nil, queue: nil) { n in
        (n.object as? UIWindow)?.overrideUserInterfaceStyle = .light
      }
    }
    step(0.5) { self.windows(.light); if variant == "scene" { self.sceneStyle(.light) } }
    step(2) { self.dump("cold") }
    step(3) { self.vc.field.becomeFirstResponder() }
    step(5) { self.dump("keyboard") }
    step(5.5) { self.windows(.light) }
    step(6.5) { self.dump("keyboard, windows given again") }
    step(7) { self.vc.setNeedsStatusBarAppearanceUpdate() }
    step(8) { self.dump("app controller asked again") }
    step(8.5) { self.scene.windows.last?.rootViewController?.setNeedsStatusBarAppearanceUpdate() }
    step(9.5) { self.dump("last window's controller asked again") }
    step(10) { self.vc.field.resignFirstResponder() }
    step(12) { self.dump("closed") }
    step(12.5) { self.sceneStyle(.light) }
    step(14) { self.dump("scene given") }
    step(14.5) { self.vc.setNeedsStatusBarAppearanceUpdate() }
    step(15.5) { self.dump("scene given, asked again"); }
    step(16) { self.sceneStyle(.unspecified); self.windows(.unspecified) }
    step(17.5) { self.dump("auto again"); say("END"); exit(0) }
    return true
  }
  func step(_ t: Double, _ f: @escaping () -> Void) { DispatchQueue.main.asyncAfter(deadline: .now() + t, execute: f) }
  func windows(_ s: UIUserInterfaceStyle) { scene.windows.forEach { $0.overrideUserInterfaceStyle = s } }
  func sceneStyle(_ s: UIUserInterfaceStyle) {
    if #available(iOS 17.0, *) {
      if s == .unspecified { scene.traitOverrides.remove(UITraitUserInterfaceStyle.self) } else { scene.traitOverrides.userInterfaceStyle = s }
    }
  }
  func dump(_ label: String) {
    say("== \(label): bar=\(scene.statusBarManager!.statusBarStyle.rawValue) scene=\(scene.traitCollection.userInterfaceStyle.rawValue) screen=\(UIScreen.main.traitCollection.userInterfaceStyle.rawValue)")
    for w in scene.windows {
      let r = w.rootViewController
      say("   \(type(of: w)) level=\(w.windowLevel.rawValue) override=\(w.overrideUserInterfaceStyle.rawValue) actual=\(w.traitCollection.userInterfaceStyle.rawValue) root=\(r.map { String(describing: type(of: $0)) } ?? "nil") prefers=\(r?.preferredStatusBarStyle.rawValue ?? -9) child=\(r?.childForStatusBarStyle.map { String(describing: type(of: $0)) } ?? "nil")")
    }
  }
}
