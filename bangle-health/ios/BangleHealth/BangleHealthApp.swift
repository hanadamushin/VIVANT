import SwiftUI

@main
struct BangleHealthApp: App {
    init() {
        // Bluetoothイベントでバックグラウンド起動されたときは画面が作られないため、
        // 同期エンジンはアプリ起動時に必ず生成しておく。
        _ = SyncEngine.shared
    }

    var body: some Scene {
        WindowGroup {
            ContentView(engine: SyncEngine.shared, ble: SyncEngine.shared.ble)
        }
    }
}
