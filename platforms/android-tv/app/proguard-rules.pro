# Atelier Score — ProGuard / R8 keep rules

# Keep WebView JavaScript bridge methods
-keepattributes JavascriptInterface
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# Keep Google Play Billing Library
-keep class com.android.billingclient.** { *; }

# Keep app package classes
-keep class com.atelier.score.** { *; }
