import CoreBluetooth
import SwiftUI

struct ContentView: View {
    @ObservedObject var engine: SyncEngine
    @ObservedObject var ble: BLEManager
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        NavigationStack {
            Form {
                Section("状態") {
                    LabeledContent("Bluetooth", value: bluetoothText)
                    LabeledContent("時計", value: ble.deviceName ?? "未選択")
                    LabeledContent("同期", value: engine.status)
                    if let d = engine.lastSyncDate {
                        LabeledContent("最終同期", value: d.formatted(date: .omitted, time: .standard))
                        LabeledContent("直近の取り込み", value: "\(engine.lastBatchCount) 件")
                    }
                    Button("今すぐ同期") { engine.requestSync() }
                        .disabled(!ble.isReady || engine.isSyncing)
                }

                Section("時計を選ぶ") {
                    if ble.isScanning {
                        ForEach(ble.found) { f in
                            Button {
                                ble.select(f.id)
                            } label: {
                                LabeledContent(f.name, value: "\(f.rssi) dBm")
                            }
                        }
                        if ble.found.isEmpty { Text("Bangle.jsを探しています…").foregroundStyle(.secondary) }
                        Button("検索をやめる") { ble.stopScan() }
                    } else {
                        Button("Bangle.jsを検索") { ble.startScan() }
                            .disabled(ble.bluetoothState != .poweredOn)
                    }
                    if ble.hasSavedDevice {
                        Button("この時計との連携を解除", role: .destructive) { ble.forget() }
                    }
                }

                Section {
                    Stepper("身長 \(Int(engine.heightCm)) cm", value: $engine.heightCm, in: 100...220, step: 1)
                    Stepper("体重 \(engine.weightKg, specifier: "%.1f") kg", value: $engine.weightKg, in: 30...200, step: 0.5)
                    Button("ヘルスケアから読み込む") { engine.loadProfileFromHealth() }
                    Button("時計に送信") { engine.sendProfile() }.disabled(!ble.isReady)
                } header: {
                    Text("プロフィール")
                } footer: {
                    Text("歩幅(距離)と消費カロリーの推定に使います。")
                }

                Section {
                    Toggle("10分以上の歩行をワークアウトとして保存", isOn: $engine.workoutsEnabled)
                    Button("ヘルスケアのアクセスを許可") { engine.authorize() }
                    Button("時計の全記録を再取り込み") { engine.resyncAll() }
                        .disabled(!ble.isReady || engine.isSyncing)
                } header: {
                    Text("ヘルスケア")
                } footer: {
                    Text("再取り込みしても、同じ記録が二重に保存されることはありません。")
                }
            }
            .navigationTitle("BangleHealth")
        }
        .onAppear { engine.authorize() }
        .onChange(of: scenePhase) { phase in
            if phase == .active { engine.appBecameActive() }
        }
    }

    private var bluetoothText: String {
        switch ble.bluetoothState {
        case .poweredOn: return ble.isReady ? "接続中" : "オン"
        case .poweredOff: return "オフ"
        case .unauthorized: return "許可されていません"
        case .unsupported: return "非対応"
        default: return "確認中"
        }
    }
}
