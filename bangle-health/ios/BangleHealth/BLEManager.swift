import CoreBluetooth
import Foundation

/// Bangle.jsのNordic UARTサービスに接続し、行単位で送受信する。
/// 一度選んだ時計には、バックグラウンドでも自動再接続する。
final class BLEManager: NSObject, ObservableObject {
    static let uartService = CBUUID(string: "6E400001-B5A3-F393-E0A9-E50E24DCCA9E")
    static let uartTX = CBUUID(string: "6E400002-B5A3-F393-E0A9-E50E24DCCA9E") // iPhone → 時計
    static let uartRX = CBUUID(string: "6E400003-B5A3-F393-E0A9-E50E24DCCA9E") // 時計 → iPhone (notify)

    struct Found: Identifiable, Equatable {
        let id: UUID
        let name: String
        var rssi: Int
    }

    @Published private(set) var bluetoothState: CBManagerState = .unknown
    @Published private(set) var found: [Found] = []
    @Published private(set) var isScanning = false
    @Published private(set) var isReady = false
    @Published private(set) var deviceName: String?

    var onReady: (() -> Void)?
    var onLine: ((String) -> Void)?
    var onDisconnect: (() -> Void)?

    private var central: CBCentralManager!
    private var peripheral: CBPeripheral?
    private var candidates: [UUID: CBPeripheral] = [:]
    private var txChar: CBCharacteristic?
    private var rxBuffer = Data()
    private var writeQueue: [Data] = []
    private var writing = false

    private static let savedIDKey = "bangle.peripheral.id"
    private static let savedNameKey = "bangle.peripheral.name"

    var hasSavedDevice: Bool { UserDefaults.standard.string(forKey: Self.savedIDKey) != nil }

    override init() {
        super.init()
        deviceName = UserDefaults.standard.string(forKey: Self.savedNameKey)
        central = CBCentralManager(
            delegate: self, queue: .main,
            options: [CBCentralManagerOptionRestoreIdentifierKey: "bangle-health-central"])
    }

    // MARK: - Public API

    func startScan() {
        guard central.state == .poweredOn else { return }
        found = []
        candidates = [:]
        isScanning = true
        central.scanForPeripherals(withServices: nil)
    }

    func stopScan() {
        if central.state == .poweredOn { central.stopScan() }
        isScanning = false
    }

    func select(_ id: UUID) {
        guard let p = candidates[id] else { return }
        stopScan()
        if let old = peripheral, old.identifier != id { central.cancelPeripheralConnection(old) }
        UserDefaults.standard.set(id.uuidString, forKey: Self.savedIDKey)
        UserDefaults.standard.set(p.name, forKey: Self.savedNameKey)
        deviceName = p.name
        connect(p)
    }

    func forget() {
        UserDefaults.standard.removeObject(forKey: Self.savedIDKey)
        UserDefaults.standard.removeObject(forKey: Self.savedNameKey)
        if let p = peripheral { central.cancelPeripheralConnection(p) }
        peripheral = nil
        deviceName = nil
        resetLink()
    }

    /// 時計のJSコンソールで1行実行する (先頭の \x10 はエコー抑止)。
    func send(js: String) {
        guard isReady, let data = ("\u{10}" + js + "\n").data(using: .utf8) else { return }
        var i = 0
        while i < data.count {
            let e = min(i + 20, data.count)
            writeQueue.append(data.subdata(in: i..<e))
            i = e
        }
        pump()
    }

    // MARK: - Internals

    private func connect(_ p: CBPeripheral) {
        peripheral = p
        p.delegate = self
        // タイムアウトしないので、時計が圏内に戻ればiOSが接続してアプリを起こしてくれる
        central.connect(p, options: nil)
    }

    private func resetLink() {
        isReady = false
        txChar = nil
        rxBuffer.removeAll()
        writeQueue.removeAll()
        writing = false
    }

    private func pump() {
        guard !writing, let p = peripheral, let c = txChar, !writeQueue.isEmpty else { return }
        let chunk = writeQueue.removeFirst()
        if c.properties.contains(.write) {
            writing = true
            p.writeValue(chunk, for: c, type: .withResponse)
        } else {
            p.writeValue(chunk, for: c, type: .withoutResponse)
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.03) { [weak self] in self?.pump() }
        }
    }

    private func consume(_ data: Data) {
        rxBuffer.append(data)
        while let nl = rxBuffer.firstIndex(of: 0x0A) {
            let lineData = rxBuffer.subdata(in: rxBuffer.startIndex..<nl)
            rxBuffer.removeSubrange(rxBuffer.startIndex...nl)
            let line = String(decoding: lineData, as: UTF8.self)
                .trimmingCharacters(in: .whitespacesAndNewlines)
            if !line.isEmpty { onLine?(line) }
        }
        if rxBuffer.count > 4096 { rxBuffer.removeAll() } // 改行の来ないゴミを捨てる
    }
}

extension BLEManager: CBCentralManagerDelegate {
    func centralManager(_ central: CBCentralManager, willRestoreState dict: [String: Any]) {
        if let ps = dict[CBCentralManagerRestoredStatePeripheralsKey] as? [CBPeripheral], let p = ps.first {
            peripheral = p
            p.delegate = self
        }
    }

    func centralManagerDidUpdateState(_ central: CBCentralManager) {
        bluetoothState = central.state
        guard central.state == .poweredOn else {
            resetLink()
            isScanning = false
            return
        }
        if peripheral == nil,
           let s = UserDefaults.standard.string(forKey: Self.savedIDKey), let id = UUID(uuidString: s) {
            peripheral = central.retrievePeripherals(withIdentifiers: [id]).first
        }
        guard let p = peripheral else { return }
        p.delegate = self
        if p.state == .connected {
            p.discoverServices([Self.uartService])
        } else {
            connect(p)
        }
    }

    func centralManager(_ central: CBCentralManager, didDiscover peripheral: CBPeripheral,
                        advertisementData: [String: Any], rssi RSSI: NSNumber) {
        let name = (advertisementData[CBAdvertisementDataLocalNameKey] as? String) ?? peripheral.name ?? ""
        guard name.hasPrefix("Bangle") else { return }
        candidates[peripheral.identifier] = peripheral
        if let i = found.firstIndex(where: { $0.id == peripheral.identifier }) {
            found[i].rssi = RSSI.intValue
        } else {
            found.append(Found(id: peripheral.identifier, name: name, rssi: RSSI.intValue))
        }
    }

    func centralManager(_ central: CBCentralManager, didConnect peripheral: CBPeripheral) {
        resetLink()
        peripheral.discoverServices([Self.uartService])
    }

    func centralManager(_ central: CBCentralManager, didFailToConnect peripheral: CBPeripheral, error: Error?) {
        if peripheral.identifier == self.peripheral?.identifier, hasSavedDevice { connect(peripheral) }
    }

    func centralManager(_ central: CBCentralManager, didDisconnectPeripheral peripheral: CBPeripheral, error: Error?) {
        guard peripheral.identifier == self.peripheral?.identifier else { return }
        resetLink()
        onDisconnect?()
        if hasSavedDevice { connect(peripheral) }
    }
}

extension BLEManager: CBPeripheralDelegate {
    func peripheral(_ peripheral: CBPeripheral, didDiscoverServices error: Error?) {
        guard let s = peripheral.services?.first(where: { $0.uuid == Self.uartService }) else { return }
        peripheral.discoverCharacteristics([Self.uartTX, Self.uartRX], for: s)
    }

    func peripheral(_ peripheral: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: Error?) {
        for c in service.characteristics ?? [] {
            if c.uuid == Self.uartTX { txChar = c }
            if c.uuid == Self.uartRX { peripheral.setNotifyValue(true, for: c) }
        }
    }

    func peripheral(_ peripheral: CBPeripheral, didUpdateNotificationStateFor characteristic: CBCharacteristic, error: Error?) {
        guard characteristic.uuid == Self.uartRX, characteristic.isNotifying, txChar != nil, !isReady else { return }
        isReady = true
        onReady?()
    }

    func peripheral(_ peripheral: CBPeripheral, didUpdateValueFor characteristic: CBCharacteristic, error: Error?) {
        guard characteristic.uuid == Self.uartRX, let v = characteristic.value else { return }
        consume(v)
    }

    func peripheral(_ peripheral: CBPeripheral, didWriteValueFor characteristic: CBCharacteristic, error: Error?) {
        writing = false
        pump()
    }

    func peripheral(_ peripheral: CBPeripheral, didModifyServices invalidatedServices: [CBService]) {
        resetLink()
        peripheral.discoverServices([Self.uartService])
    }
}
