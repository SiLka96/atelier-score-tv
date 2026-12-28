import Foundation
import StoreKit

/// StoreKit 2 manager for Atelier Club Pro on Apple tvOS.
@MainActor
final class StoreKitManager: ObservableObject {
    static let productIds: [String] = [
        "atelier_club_pro_monthly",
        "atelier_club_pro_yearly",
        "atelier_club_pro_lifetime"
    ]

    @Published private(set) var products: [Product] = []
    @Published private(set) var isProUnlocked: Bool = false
    @Published private(set) var activeProductId: String?

    private var updatesTask: Task<Void, Never>?

    init() {
        updatesTask = observeTransactionUpdates()
        Task {
            await loadProducts()
            await refreshEntitlements()
        }
    }

    deinit {
        updatesTask?.cancel()
    }

    func loadProducts() async {
        do {
            let loaded = try await Product.products(for: Self.productIds)
            products = loaded.sorted { $0.price < $1.price }
        } catch {
            // Products unavailable in offline/simulator environments
        }
    }

    func purchase(_ product: Product) async -> Bool {
        do {
            let result = try await product.purchase()
            switch result {
            case .success(let verification):
                let transaction = try checkVerified(verification)
                await transaction.finish()
                await refreshEntitlements()
                return true
            case .userCancelled, .pending:
                return false
            @unknown default:
                return false
            }
        } catch {
            return false
        }
    }

    func refreshEntitlements() async {
        var unlocked = false
        var activeId: String?

        for await result in Transaction.currentEntitlements {
            guard let transaction = try? checkVerified(result) else { continue }
            if Self.productIds.contains(transaction.productID),
               transaction.revocationDate == nil {
                unlocked = true
                activeId = transaction.productID
                break
            }
        }

        isProUnlocked = unlocked
        activeProductId = activeId
    }

    func restorePurchases() async {
        try? await AppStore.sync()
        await refreshEntitlements()
    }

    private func observeTransactionUpdates() -> Task<Void, Never> {
        Task.detached { [weak self] in
            for await result in Transaction.updates {
                guard let self else { return }
                if let transaction = try? self.checkVerified(result) {
                    await transaction.finish()
                    await self.refreshEntitlements()
                }
            }
        }
    }

    nonisolated private func checkVerified<T>(_ result: VerificationResult<T>) throws -> T {
        switch result {
        case .unverified:
            throw StoreError.failedVerification
        case .verified(let safe):
            return safe
        }
    }

    enum StoreError: Error {
        case failedVerification
    }
}
