import Foundation

/// 連続した歩行・ランニングのまとまり。
struct Bout: Equatable {
    let start: Date
    let end: Date
    let steps: Int
    let dist: Double
    let kcal: Double
    let isRunning: Bool
}

/// 1分ごとの記録から「10分以上続いた歩行」を切り出す。
/// 同期は1分単位で届くので、進行中のまとまりはUserDefaultsに保持する。
final class BoutDetector {
    static let minCadence = 60.0        // これ未満の区間は歩行とみなさない (歩/分)
    static let maxGap = 120             // この秒数を超えて途切れたら別のまとまり
    static let minDuration = 600.0      // ワークアウトとして保存する最短時間 (秒)
    static let idleClose = 300.0        // 最後の記録からこの秒数たったら確定

    private static let key = "bout.open"
    private var open: [ActivityRecord]

    init() {
        if let d = UserDefaults.standard.data(forKey: Self.key),
           let r = try? JSONDecoder().decode([ActivityRecord].self, from: d) {
            open = r
        } else {
            open = []
        }
    }

    /// 記録を時刻順に追加する。直前のまとまりが確定した場合はそれを返す。
    func add(_ r: ActivityRecord) -> Bout? {
        guard r.cadence >= Self.minCadence else { return nil }
        var closed: Bout?
        if let last = open.last {
            if r.ts <= last.ts { return nil } // 再送された古い記録
            if r.ts - (last.ts + last.dur) > Self.maxGap { closed = close() }
        }
        open.append(r)
        persist()
        return closed
    }

    /// しばらく歩いていなければ、進行中のまとまりを確定する。
    func closeIfIdle(now: Date = Date()) -> Bout? {
        guard let last = open.last, now.timeIntervalSince(last.end) > Self.idleClose else { return nil }
        return close()
    }

    private func close() -> Bout? {
        defer { open = []; persist() }
        guard let first = open.first, let last = open.last,
              last.end.timeIntervalSince(first.start) >= Self.minDuration else { return nil }
        let steps = open.reduce(0) { $0 + $1.steps }
        let secs = open.reduce(0) { $0 + $1.dur }
        return Bout(
            start: first.start, end: last.end, steps: steps,
            dist: open.reduce(0) { $0 + $1.dist }, kcal: open.reduce(0) { $0 + $1.kcal },
            isRunning: secs > 0 && Double(steps) * 60 / Double(secs) >= 140)
    }

    private func persist() {
        UserDefaults.standard.set(try? JSONEncoder().encode(open), forKey: Self.key)
    }
}
