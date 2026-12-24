import UIKit
import WebKit
import GoogleMobileAds

/// 광고 두 가지를 맡는다.
///   보상형: 옷장이나 학습 결과 화면에서 "광고 보고 치즈 받기"를 누를 때만 뜬다.
///   배너(1.5.8): 한 바퀴를 마친 결과 화면 맨 아래 한 줄. 그 화면에 있는 동안만 웹뷰 위에 얹는다.
/// 언제 보여줄지 · 하루 몇 번 · 치즈를 몇 개 줄지는 웹(www/js/ads.js)이 정하고,
/// 여기서는 광고를 불러와 띄우고 "끝까지 봤는지"만 알려준다.
///
/// 광고는 기기 밖과 통신한다. 그래서
///   · 앱을 켤 때는 광고 SDK 를 깨우지 않는다. 광고 버튼을 처음 누르거나 배너 자리가 처음 나올 때 깨운다.
///   · 맞춤형이 아닌 광고만 청한다(npa=1). 추적 허용 창(ATT)을 띄우지 않고 광고 식별자도 쓰지 않는다.
///   · 레시피 · 학습 기록 같은 앱 데이터는 광고 쪽에 넘기지 않는다.
///
/// 웹 → 앱: window.webkit.messageHandlers.amgijwiAd.postMessage({op: "show" | "cancel" | "banner" | "bannerCover" | "bannerOff"})
///   show    광고를 불러와 띄워 달라
///   cancel  기다리다 그만뒀다. 아직 뜨지 않았으면 띄우지 말라
///   banner       배너를 이 자리(x · y · w · h, 화면 pt)에 두라. 이미 있으면 자리만 옮긴다. covered 면 숨긴 채로
///   bannerCover  배너 위에 다른 창이 떴다(on: true) · 걷혔다(false). 배너는 웹뷰 위에 있어 그대로 두면 창을 가린다
///   bannerOff    결과 화면을 떠났다. 배너를 없앤다(새로고침도 멈춘다)
/// 앱 → 웹: adResultFromApp("showing" | "rewarded" | "closed" | "failed")
///   showing   광고가 떴다(웹은 이때부터 기다리는 시간을 재지 않는다)
///   rewarded  끝까지 봤다(보상 조건을 채웠다)
///   closed    중간에 닫았다
///   failed    광고가 없거나 불러오지 못했다(통신이 안 될 때 포함)
///          adBannerFromApp("shown" | "failed")   배너가 나왔다 · 못 불러왔다
final class AdBridge: NSObject {

    /// 웹이 postMessage 로 부르는 이름. ads.js 의 adBridge() 와 같아야 한다.
    static let name = "amgijwiAd"
    /// 결과를 웹에 알릴 때 부르는 함수. ads.js 에 있다.
    static let reply = "adResultFromApp"
    static let bannerReply = "adBannerFromApp"

    /// 구글이 공개해 둔 시험용 보상형 광고 단위. 개발 빌드는 늘 이것을 쓴다
    /// (개발 중에 진짜 광고를 띄우면 무효 트래픽으로 계정이 막힐 수 있다).
    private static let testUnit = "ca-app-pub-3940256099942544/1712485313"
    /// 구글이 공개해 둔 시험용 배너(고정 크기) 단위.
    private static let testBannerUnit = "ca-app-pub-3940256099942544/2934735716"

    /// 광고 단위 ID. Info.plist 의 AmgijwiRewardedUnit(project.yml)에 적는다. 비어 있으면 광고 기능 전체가 꺼진다.
    private static var unit: String { unitID("AmgijwiRewardedUnit", test: testUnit) }
    /// 배너 광고 단위 ID(AmgijwiBannerUnit). 비어 있으면 배너만 꺼진다.
    private static var bannerUnit: String { unitID("AmgijwiBannerUnit", test: testBannerUnit) }

    private static func unitID(_ key: String, test: String) -> String {
        let real = (Bundle.main.object(forInfoDictionaryKey: key) as? String ?? "")
            .trimmingCharacters(in: .whitespaces)
        #if DEBUG
        return real.isEmpty ? "" : test
        #else
        return real
        #endif
    }

    /// 광고를 켤지. AmgijwiAdsEnabled 를 false 로 두거나 광고 단위를 비우면 웹에 광고 버튼이 나오지 않는다.
    static var enabled: Bool {
        (Bundle.main.object(forInfoDictionaryKey: "AmgijwiAdsEnabled") as? Bool ?? false) && !unit.isEmpty
    }

    /// 결과 화면 배너를 켤지. 광고 전체가 꺼져 있으면 배너도 꺼진다.
    static var bannerEnabled: Bool { enabled && !bannerUnit.isEmpty }

    private weak var webView: WKWebView?
    private weak var host: UIViewController?
    private var started = false
    private var busy = false
    private var earned = false
    /// 몇 번째 부탁인지. 웹이 그만둔(cancel) 부탁의 광고가 뒤늦게 불려 와도 띄우지 않으려고 센다.
    private var turn = 0
    private var ad: RewardedAd?
    private var banner: BannerView?

    func attach(_ webView: WKWebView, host: UIViewController) {
        self.webView = webView
        self.host = host
    }

    private func send(_ result: String) {
        if result != "showing" {
            busy = false
            ad = nil
        }
        let js = "typeof \(AdBridge.reply) === 'function' && \(AdBridge.reply)('\(result)')"
        DispatchQueue.main.async { self.webView?.evaluateJavaScript(js, completionHandler: nil) }
    }

    private func show() {
        guard AdBridge.enabled else { send("failed"); return }
        guard !busy else { return }      // 이미 불러오는 중이거나 떠 있다. 그 결과가 답이 된다
        busy = true
        earned = false
        turn += 1
        let mine = turn
        wake { [weak self] in self?.load(mine) }
    }

    /// 광고 SDK 는 여기서 처음 깨어난다. 전체 이용가 광고만 받는다(처리방침에 적은 대로).
    private func wake(_ then: @escaping () -> Void) {
        if started { then(); return }
        MobileAds.shared.requestConfiguration.maxAdContentRating = .general
        MobileAds.shared.start { [weak self] _ in
            DispatchQueue.main.async {
                self?.started = true
                then()
            }
        }
    }

    /// 맞춤형이 아닌 광고만 청한다.
    private func request() -> Request {
        let request = Request()
        let extras = Extras()
        extras.additionalParameters = ["npa": "1"]
        request.register(extras)
        return request
    }

    /// 웹이 기다리다 그만뒀다. 아직 뜨지 않은 광고는 버린다(이미 뜬 광고는 그대로 두고 그 결과를 알린다).
    private func cancel() {
        guard busy, ad == nil else { return }
        turn += 1
        busy = false
    }

    private func load(_ mine: Int) {
        guard mine == turn else { return }
        RewardedAd.load(with: AdBridge.unit, request: request()) { [weak self] ad, error in
            DispatchQueue.main.async {
                guard let self = self, mine == self.turn else { return }      // 그만둔 부탁이면 띄우지 않는다
                guard let ad = ad, error == nil, let host = self.host else {
                    self.send("failed")
                    return
                }
                self.ad = ad
                ad.fullScreenContentDelegate = self
                ad.present(from: host) { [weak self] in
                    self?.earned = true
                }
            }
        }
    }

    // MARK: 결과 화면 배너

    /// 웹이 비워 둔 자리 한가운데에 320×50 배너를 얹는다. 이미 있으면 자리만 옮긴다(다시 청하지 않는다).
    private func placeBanner(_ slot: CGRect, covered: Bool) {
        guard AdBridge.bannerEnabled, let webView = webView, let host = host else { return }
        let size = AdSizeBanner.size
        let frame = CGRect(x: (slot.midX - size.width / 2).rounded(), y: slot.minY.rounded(),
                           width: size.width, height: size.height)
        if let banner = banner {
            banner.frame = frame
            banner.isHidden = covered
            return
        }
        let view = BannerView(adSize: AdSizeBanner)
        view.adUnitID = AdBridge.bannerUnit
        view.rootViewController = host
        view.delegate = self
        view.frame = frame
        view.isHidden = covered
        webView.addSubview(view)
        banner = view
        wake { [weak self, weak view] in
            guard let self = self, let view = view, view === self.banner else { return }      // 그사이 화면을 떠났다
            view.load(self.request())
        }
    }

    /// 배너를 없앤다. 뷰를 버리면 자동 새로고침도 멈춘다.
    func bannerOff() {
        banner?.delegate = nil
        banner?.removeFromSuperview()
        banner = nil
    }

    private func sendBanner(_ result: String) {
        let js = "typeof \(AdBridge.bannerReply) === 'function' && \(AdBridge.bannerReply)('\(result)')"
        webView?.evaluateJavaScript(js, completionHandler: nil)
    }
}

extension AdBridge: BannerViewDelegate {

    func bannerViewDidReceiveAd(_ bannerView: BannerView) {
        if bannerView === banner { sendBanner("shown") }
    }

    func bannerView(_ bannerView: BannerView, didFailToReceiveAdWithError error: Error) {
        if bannerView === banner { sendBanner("failed") }
    }
}

extension AdBridge: WKScriptMessageHandler {

    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage) {
        /// 앱이 띄운 화면(번들 스킴)에서 온 부탁만 받는다.
        guard message.frameInfo.isMainFrame,
              message.frameInfo.request.url?.scheme == BundleSchemeHandler.scheme,
              let body = message.body as? [String: Any],
              let op = body["op"] as? String else { return }
        switch op {
        case "show": show()
        case "cancel": cancel()
        case "banner":
            guard let x = body["x"] as? Double, let y = body["y"] as? Double,
                  let w = body["w"] as? Double, let h = body["h"] as? Double else { return }
            placeBanner(CGRect(x: x, y: y, width: w, height: h), covered: body["covered"] as? Bool ?? false)
        case "bannerCover": banner?.isHidden = body["on"] as? Bool ?? false
        case "bannerOff": bannerOff()
        default: break
        }
    }
}

extension AdBridge: FullScreenContentDelegate {

    func adWillPresentFullScreenContent(_ ad: FullScreenPresentingAd) {
        send("showing")
    }

    func adDidDismissFullScreenContent(_ ad: FullScreenPresentingAd) {
        send(earned ? "rewarded" : "closed")
    }

    func ad(_ ad: FullScreenPresentingAd, didFailToPresentFullScreenContentWithError error: Error) {
        send("failed")
    }
}
