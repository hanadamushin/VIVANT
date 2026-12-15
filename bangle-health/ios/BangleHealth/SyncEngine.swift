import Combine
import Foundation

/// BLEで受け取った記録をHealthKitへ流し込む同期の本体。
/// 流れ: 接続 → 時刻・プロフィール送信 → sync要求 → HK:r×N → HK:e → 保存 → lastTs更新
final class SyncEngine: ObservableObject {
    static let shared = SyncEngine()

    let ble = BLEManager()
    let health = HealthStore()

    @Published private(set) var status = "未接続"
    @Published private(set) var lastSyncDate: Date?
    @Published private(set) var lastBatchCount = 0
    @Published private(set) var isSyncing = false

    @Published var heightCm: Double { didSet { defaults.set(heightCm, forKey: "profile.height") } }
    @Published var weightKg: Double { didSet { defaults.set(weightKg, forKey: "profile.weight") } }
    @Published var workoutsEnabled: Bool { didSet { defaults.set(workoutsEnabled, forKey: "workouts.enabled") } }
    private(set) var lastTs: Int { didSet { defaults.set(lastTs, forKey: "sync.lastTs") } }

    private let defaults = UserDefaults.standard
    private var batch: [ActivityRecord] = []
    private var pendingSync = false
    private var retried = false
    private var watchdog: DispatchWorkItem?
    private let bouts = BoutDetector()

    private init() {
        let d = UserDefaults.standard
        heightCm = d.object(forKey: "profile.height") as? Double ?? 170
        weightKg = d.object(forKey: "profile.weight") as? Double ?? 65
        workoutsEnabled = d.bool(forKey: "workouts.enabled")
        lastTs = d.integer(forKey: "sync.lastTs")
        ble.onReady = { [weak self] in self?.linkReady() }
        ble.onLine = { [weak self] in self?.handle(line: $0) }
        ble.onDisconnect = { [weak self] in
            self?.finishSync()
            self?.batch = []
            self?.status = "未接続 (自動で再接続します)"
        }
    }

    // MARK: - UIから呼ぶ操作

    func authorize() {
        Task {
            do {
                try await health.requestAuthorization()
            } catch {
                await MainActor.run { self.status = "ヘルスケアの許可に失敗: \(error.localizedDescription)" }
            }
        }
    }

    func loadProfileFromHealth() {
        Task {
            let p = await health.readProfile()
            await MainActor.run {
                if let h = p.heightCm { self.heightCm = h.rounded() }
                if let w = p.weightKg { self.weightKg = (w * 10).rounded() / 10 }
                self.sendProfile()
            }
        }
    }

    func sendProfile() {
        ble.send(js: "HK({t:\"prof\",h:\(Int(heightCm)),w:\(String(format: "%.1f", weightKg))})")
    }

    func requestSync() {
        guard ble.isReady else { return }
        if isSyncing { pendingSync = true; return }
        isSyncing = true
        batch = []
        status = "同期中…"
        ble.send(js: "HK({t:\"sync\",after:\(lastTs)})")
        armWatchdog()
    }

    /// 時計に残っている全記録(最大8日分)を取り込み直す。同期IDがあるので重複はしない。
    func resyncAll() {
        lastTs = 0
        requestSync()
    }

    /// アプリが前面に来たときに呼ぶ。
    func appBecameActive() {
        requestSync()
        flushIdleBout()
    }

    // MARK: - 同期処理

    private func linkReady() {
        status = "接続済み"
        let tz = Double(TimeZone.current.secondsFromGMT()) / 3600
        ble.send(js: "HK({t:\"time\",ts:\(Int(Date().timeIntervalSince1970)),tz:\(tz)})")
        sendProfile()
        requestSync()
    }

    private func handle(line: String) {
        guard let msg = BangleMessage(line: line) else { return }
        switch msg {
        case .record(let r):
            guard isSyncing else { return }
            if r.ts > lastTs { batch.append(r) }
            armWatchdog()
        case .end(let count):
            guard isSyncing else { return }
            complete(expected: count)
        case .newData:
            requestSync()
        }
    }

    private func complete(expected: Int) {
        watchdog?.cancel()
        let records = batch.sorted { $0.ts < $1.ts }
        batch = []
        guard records.count == expected else {
            // 行が欠けた。1回だけやり直す
            finishSync(runPending: false)
            if !retried { retried = true; requestSync() } else { status = "同期に失敗 (受信データ不整合)" }
            return
        }
        retried = false
        guard let newest = records.last else {
            lastSyncDate = Date()
            status = "接続済み"
            finishSync()
            flushIdleBout()
            return
        }
        Task {
            do {
                try await health.save(records)
                await MainActor.run {
                    self.lastTs = newest.ts
                    self.lastSyncDate = Date()
                    self.lastBatchCount = records.count
                    self.status = "接続済み"
                    self.detectBouts(in: records)
                    self.finishSync()
                }
            } catch {
                await MainActor.run {
                    self.status = "ヘルスケアへの保存に失敗: \(error.localizedDescription)"
                    self.finishSync(runPending: false)
                }
            }
        }
    }

    private func finishSync(runPending: Bool = true) {
        watchdog?.cancel()
        isSyncing = false
        let again = pendingSync
        pendingSync = false
        if again && runPending { requestSync() }
    }

    private func armWatchdog() {
        watchdog?.cancel()
        let w = DispatchWorkItem { [weak self] in
            guard let self, self.isSyncing else { return }
            self.batch = []
            self.status = "同期がタイムアウトしました"
            self.finishSync()
        }
        watchdog = w
        DispatchQueue.main.asyncAfter(deadline: .now() + 20, execute: w)
    }

    // MARK: - ワークアウト

    private func detectBouts(in records: [ActivityRecord]) {
        var closed: [Bout] = []
        for r in records { if let b = bouts.add(r) { closed.append(b) } }
        if let b = bouts.closeIfIdle() { closed.append(b) }
        saveWorkouts(closed)
    }

    private func flushIdleBout() {
        if let b = bouts.closeIfIdle() { saveWorkouts([b]) }
    }

    private func saveWorkouts(_ list: [Bout]) {
        guard workoutsEnabled, !list.isEmpty else { return }
        Task {
            for b in list { try? await health.saveWorkout(b) }
        }
    }
}
