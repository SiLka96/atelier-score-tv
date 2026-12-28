package com.atelier.score

import android.app.Activity
import com.android.billingclient.api.AcknowledgePurchaseParams
import com.android.billingclient.api.BillingClient
import com.android.billingclient.api.BillingClientStateListener
import com.android.billingclient.api.BillingFlowParams
import com.android.billingclient.api.BillingResult
import com.android.billingclient.api.PendingPurchasesParams
import com.android.billingclient.api.ProductDetails
import com.android.billingclient.api.Purchase
import com.android.billingclient.api.PurchasesUpdatedListener
import com.android.billingclient.api.QueryProductDetailsParams
import com.android.billingclient.api.QueryPurchasesParams
import org.json.JSONArray
import org.json.JSONObject

/**
 * Google Play Billing 7.1.1 manager for Atelier Club Pro:
 *   - atelier_club_pro_monthly  ($2.99 / mo)
 *   - atelier_club_pro_yearly   ($19.99 / yr)
 *   - atelier_club_pro_lifetime ($24.99 one-time)
 */
class BillingManager(
    private val activity: Activity,
    private val onEntitlementChanged: (isPro: Boolean, activeSku: String?) -> Unit
) : PurchasesUpdatedListener {

    private val billingClient: BillingClient = BillingClient.newBuilder(activity)
        .setListener(this)
        .enablePendingPurchases(
            PendingPurchasesParams.newBuilder().enableOneTimeProducts().build()
        )
        .build()

    private val productDetailsMap = mutableMapOf<String, ProductDetails>()
    private var proUnlocked: Boolean = false
    private var activeSku: String? = null

    fun startConnection() {
        billingClient.startConnection(object : BillingClientStateListener {
            override fun onBillingSetupFinished(result: BillingResult) {
                if (result.responseCode == BillingClient.BillingResponseCode.OK) {
                    queryProducts()
                    restorePurchases()
                }
            }

            override fun onBillingServiceDisconnected() {
                // Reconnect lazily on next user action
            }
        })
    }

    fun endConnection() {
        if (billingClient.isReady) {
            billingClient.endConnection()
        }
    }

    fun isProUnlocked(): Boolean = proUnlocked

    fun getProductsJson(): String {
        val arr = JSONArray()
        listOf(
            Triple(SKU_MONTHLY, "$2.99", "Monthly"),
            Triple(SKU_YEARLY, "$19.99", "Yearly"),
            Triple(SKU_LIFETIME, "$24.99", "Lifetime")
        ).forEach { (sku, fallbackPrice, label) ->
            val details = productDetailsMap[sku]
            val price = when (sku) {
                SKU_LIFETIME -> details?.oneTimePurchaseOfferDetails?.formattedPrice ?: fallbackPrice
                else -> details?.subscriptionOfferDetails?.firstOrNull()
                    ?.pricingPhases?.pricingPhaseList?.firstOrNull()?.formattedPrice ?: fallbackPrice
            }
            arr.put(
                JSONObject()
                    .put("sku", sku)
                    .put("label", label)
                    .put("price", price)
                    .put("available", details != null)
            )
        }
        return arr.toString()
    }

    fun launchPurchase(sku: String) {
        if (!billingClient.isReady) {
            startConnection()
            return
        }
        val details = productDetailsMap[sku] ?: return
        val paramsBuilder = BillingFlowParams.ProductDetailsParams.newBuilder()
            .setProductDetails(details)

        if (sku != SKU_LIFETIME) {
            val offerToken = details.subscriptionOfferDetails?.firstOrNull()?.offerToken
            if (!offerToken.isNullOrBlank()) {
                paramsBuilder.setOfferToken(offerToken)
            }
        }

        val flowParams = BillingFlowParams.newBuilder()
            .setProductDetailsParamsList(listOf(paramsBuilder.build()))
            .build()

        billingClient.launchBillingFlow(activity, flowParams)
    }

    fun restorePurchases() {
        if (!billingClient.isReady) return

        val subsParams = QueryPurchasesParams.newBuilder()
            .setProductType(BillingClient.ProductType.SUBS)
            .build()
        billingClient.queryPurchasesAsync(subsParams) { subsResult, subsPurchases ->
            var unlocked = false
            var sku: String? = null
            if (subsResult.responseCode == BillingClient.BillingResponseCode.OK) {
                val valid = subsPurchases.firstOrNull { it.purchaseState == Purchase.PurchaseState.PURCHASED }
                if (valid != null) {
                    unlocked = true
                    sku = valid.products.firstOrNull()
                    acknowledgeIfNeeded(valid)
                }
            }

            val inAppParams = QueryPurchasesParams.newBuilder()
                .setProductType(BillingClient.ProductType.INAPP)
                .build()
            billingClient.queryPurchasesAsync(inAppParams) { inAppResult, inAppPurchases ->
                if (!unlocked && inAppResult.responseCode == BillingClient.BillingResponseCode.OK) {
                    val valid = inAppPurchases.firstOrNull { it.purchaseState == Purchase.PurchaseState.PURCHASED }
                    if (valid != null) {
                        unlocked = true
                        sku = valid.products.firstOrNull()
                        acknowledgeIfNeeded(valid)
                    }
                }
                proUnlocked = unlocked
                activeSku = sku
                onEntitlementChanged(proUnlocked, activeSku)
            }
        }
    }

    override fun onPurchasesUpdated(result: BillingResult, purchases: MutableList<Purchase>?) {
        if (result.responseCode == BillingClient.BillingResponseCode.OK && purchases != null) {
            for (purchase in purchases) {
                if (purchase.purchaseState == Purchase.PurchaseState.PURCHASED) {
                    proUnlocked = true
                    activeSku = purchase.products.firstOrNull()
                    acknowledgeIfNeeded(purchase)
                    onEntitlementChanged(true, activeSku)
                }
            }
        }
    }

    private fun queryProducts() {
        val subsList = listOf(SKU_MONTHLY, SKU_YEARLY).map { sku ->
            QueryProductDetailsParams.Product.newBuilder()
                .setProductId(sku)
                .setProductType(BillingClient.ProductType.SUBS)
                .build()
        }
        billingClient.queryProductDetailsAsync(
            QueryProductDetailsParams.newBuilder().setProductList(subsList).build()
        ) { result, details ->
            if (result.responseCode == BillingClient.BillingResponseCode.OK) {
                details.forEach { productDetailsMap[it.productId] = it }
            }
        }

        val inAppList = listOf(
            QueryProductDetailsParams.Product.newBuilder()
                .setProductId(SKU_LIFETIME)
                .setProductType(BillingClient.ProductType.INAPP)
                .build()
        )
        billingClient.queryProductDetailsAsync(
            QueryProductDetailsParams.newBuilder().setProductList(inAppList).build()
        ) { result, details ->
            if (result.responseCode == BillingClient.BillingResponseCode.OK) {
                details.forEach { productDetailsMap[it.productId] = it }
            }
        }
    }

    private fun acknowledgeIfNeeded(purchase: Purchase) {
        if (purchase.isAcknowledged) return
        val params = AcknowledgePurchaseParams.newBuilder()
            .setPurchaseToken(purchase.purchaseToken)
            .build()
        billingClient.acknowledgePurchase(params) { /* handled silently */ }
    }

    companion object {
        const val SKU_MONTHLY = "atelier_club_pro_monthly"
        const val SKU_YEARLY = "atelier_club_pro_yearly"
        const val SKU_LIFETIME = "atelier_club_pro_lifetime"
    }
}
