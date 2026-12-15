import Foundation
import HealthKit

/// HealthKitへの書き込みと、身長・体重の読み取り。
final class HealthStore {
    private let store = HKHealthStore()
    private let device = HKDevice(
        name: "Bangle.js 2", manufacturer: "Espruino", model: "Bangle.js 2",
        hardwareVersion: nil, firmwareVersion: nil, softwareVersion: nil,
        localIdentifier: nil, udiDeviceIdentifier: nil)

    var isAvailable: Bool { HKHealthStore.isHealthDataAvailable() }

    func requestAuthorization() async throws {
        let share: Set<HKSampleType> = [
            HKQuantityType(.stepCount),
            HKQuantityType(.distanceWalkingRunning),
            HKQuantityType(.activeEnergyBurned),
            HKObjectType.workoutType(),
        ]
        let read: Set<HKObjectType> = [HKQuantityType(.height), HKQuantityType(.bodyMass)]
        try await store.requestAuthorization(toShare: share, read: read)
    }

    /// 記録を歩数・距離・アクティブエネルギーのサンプルとして保存する。
    /// 同期IDを付けているので、同じ記録を再送しても重複しない(上書きされる)。
    func save(_ records: [ActivityRecord]) async throws {
        var samples: [HKObject] = []
        for r in records {
            samples.append(sample(.stepCount, .count(), Double(r.steps), r, "steps"))
            if r.dist > 0 { samples.append(sample(.distanceWalkingRunning, .meter(), r.dist, r, "dist")) }
            if r.kcal > 0 { samples.append(sample(.activeEnergyBurned, .kilocalorie(), r.kcal, r, "kcal")) }
        }
        guard !samples.isEmpty else { return }
        try await store.save(samples)
    }

    private func sample(_ id: HKQuantityTypeIdentifier, _ unit: HKUnit, _ value: Double,
                        _ r: ActivityRecord, _ tag: String) -> HKQuantitySample {
        HKQuantitySample(
            type: HKQuantityType(id),
            quantity: HKQuantity(unit: unit, doubleValue: value),
            start: r.start, end: r.end, device: device,
            metadata: [
                HKMetadataKeySyncIdentifier: "bangle-\(tag)-\(r.ts)",
                HKMetadataKeySyncVersion: 1,
            ])
    }

    /// まとまった歩行・ランニングをワークアウトとして保存する(任意機能)。
    func saveWorkout(_ b: Bout) async throws {
        let w = HKWorkout(
            activityType: b.isRunning ? .running : .walking,
            start: b.start, end: b.end, duration: b.end.timeIntervalSince(b.start),
            totalEnergyBurned: HKQuantity(unit: .kilocalorie(), doubleValue: b.kcal),
            totalDistance: HKQuantity(unit: .meter(), doubleValue: b.dist),
            device: device,
            metadata: [
                HKMetadataKeySyncIdentifier: "bangle-workout-\(Int(b.start.timeIntervalSince1970))",
                HKMetadataKeySyncVersion: 1,
            ])
        try await store.save(w)
    }

    /// ヘルスケアに登録されている最新の身長(cm)と体重(kg)。
    func readProfile() async -> (heightCm: Double?, weightKg: Double?) {
        async let h = latest(.height, unit: .meterUnit(with: .centi))
        async let w = latest(.bodyMass, unit: .gramUnit(with: .kilo))
        return (await h, await w)
    }

    private func latest(_ id: HKQuantityTypeIdentifier, unit: HKUnit) async -> Double? {
        await withCheckedContinuation { cont in
            let sort = NSSortDescriptor(key: HKSampleSortIdentifierEndDate, ascending: false)
            let q = HKSampleQuery(sampleType: HKQuantityType(id), predicate: nil, limit: 1,
                                  sortDescriptors: [sort]) { _, samples, _ in
                cont.resume(returning: (samples?.first as? HKQuantitySample)?.quantity.doubleValue(for: unit))
            }
            store.execute(q)
        }
    }
}
