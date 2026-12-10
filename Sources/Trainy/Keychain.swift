import Foundation
import Security

/// Small secrets kept in the iOS Keychain instead of UserDefaults: they are
/// encrypted, stay out of plain backups, and survive deleting and
/// reinstalling the app, so a share code or sign-in isn't lost that way.
enum Keychain {
    private static let service = "in.co.trainy.app"

    static func data(_ account: String) -> Data? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var result: AnyObject?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess else { return nil }
        return result as? Data
    }

    /// Stores `data`, or removes the item when it is nil.
    static func set(_ data: Data?, _ account: String) {
        let match: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
        SecItemDelete(match as CFDictionary)
        guard let data else { return }
        var item = match
        item[kSecValueData as String] = data
        // Readable in the background after the first unlock (refreshes, widgets),
        // and never moved to another device in a backup.
        item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(item as CFDictionary, nil)
    }

    static func value<T: Decodable>(_ type: T.Type, _ account: String) -> T? {
        data(account).flatMap { try? JSONDecoder().decode(T.self, from: $0) }
    }

    static func setValue<T: Encodable>(_ value: T?, _ account: String) {
        set(value.flatMap { try? JSONEncoder().encode($0) }, account)
    }
}
