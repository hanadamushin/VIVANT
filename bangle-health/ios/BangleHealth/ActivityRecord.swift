import Foundation

/// Bangle.jsが記録した1区間(通常60秒)の活動量。
struct ActivityRecord: Codable, Equatable {
    let ts: Int        // 区間開始 (unix秒)
    let dur: Int       // 区間の長さ (秒)
    let steps: Int
    let dist: Double   // m
    let kcal: Double   // アクティブエネルギー

    var start: Date { Date(timeIntervalSince1970: TimeInterval(ts)) }
    var end: Date { Date(timeIntervalSince1970: TimeInterval(ts + dur)) }
    var cadence: Double { dur > 0 ? Double(steps) * 60 / Double(dur) : 0 }
}

/// Bangle.js → iPhone の1行メッセージ。
///   HK:r,<ts>,<dur>,<steps>,<dist>,<kcal>   記録
///   HK:e,<count>                            同期終了
///   HK:n                                    新しい記録あり
enum BangleMessage: Equatable {
    case record(ActivityRecord)
    case end(count: Int)
    case newData

    init?(line: String) {
        // コンソールのプロンプトやエスケープシーケンスが前に付くことがあるので "HK:" を探す
        guard let r = line.range(of: "HK:") else { return nil }
        let f = line[r.upperBound...]
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .split(separator: ",", omittingEmptySubsequences: false)
        guard let kind = f.first else { return nil }
        switch kind {
        case "r":
            guard f.count == 6,
                  let ts = Int(f[1]), let dur = Int(f[2]), let steps = Int(f[3]),
                  let dist = Double(f[4]), let kcal = Double(f[5]),
                  ts > 1_000_000_000, dur > 0, dur <= 3600, steps > 0, dist >= 0, kcal >= 0
            else { return nil }
            self = .record(ActivityRecord(ts: ts, dur: dur, steps: steps, dist: dist, kcal: kcal))
        case "e":
            guard f.count == 2, let n = Int(f[1]) else { return nil }
            self = .end(count: n)
        case "n":
            self = .newData
        default:
            return nil
        }
    }
}
