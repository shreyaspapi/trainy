import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

// Keys and signing come from android/secrets.properties locally (git-ignored)
// or from environment variables in CI. Every one is optional for a debug build.
val secrets = Properties().apply {
    val f = rootProject.file("secrets.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}
fun secret(name: String): String = (System.getenv(name) ?: secrets.getProperty(name) ?: "")

android {
    namespace = "app.trainy"
    compileSdk = 36

    defaultConfig {
        applicationId = "in.co.trainy.app"
        minSdk = 26
        targetSdk = 36
        versionCode = (System.getenv("TRAINY_VERSION_CODE") ?: "1").toInt()
        versionName = "1.1.4"
        manifestPlaceholders["MAPS_API_KEY"] = secret("MAPS_API_KEY")
        buildConfigField("String", "SERVER", "\"https://api.trainy.co.in\"")
        // Sign in with Apple's web flow: the Services ID and the backend's return URL.
        buildConfigField("String", "APPLE_SERVICES_ID", "\"in.co.trainy.web\"")
        // Firebase (FCM) is set up from these at runtime, so no google-services.json is needed.
        buildConfigField("String", "FCM_PROJECT_ID", "\"${secret("FCM_PROJECT_ID")}\"")
        buildConfigField("String", "FCM_APP_ID", "\"${secret("FCM_APP_ID")}\"")
        buildConfigField("String", "FCM_API_KEY", "\"${secret("FCM_API_KEY")}\"")
        buildConfigField("String", "FCM_SENDER_ID", "\"${secret("FCM_SENDER_ID")}\"")
    }

    signingConfigs {
        create("release") {
            val store = secret("TRAINY_KEYSTORE_PATH")
            if (store.isNotEmpty()) {
                storeFile = file(store)
                storePassword = secret("TRAINY_KEYSTORE_PASSWORD")
                keyAlias = secret("TRAINY_KEY_ALIAS")
                keyPassword = secret("TRAINY_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            if (secret("TRAINY_KEYSTORE_PATH").isNotEmpty()) signingConfig = signingConfigs.getByName("release")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    // The languages in res/values-*/ (from localization/, see tools/l10n/build.mjs)
    // are listed for Android's per-app language setting.
    androidResources {
        generateLocaleConfig = true
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }
    testOptions { unitTests.isReturnDefaultValues = true }
}

kotlin { jvmToolchain(17) }

dependencies {
    implementation(project(":core"))
    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.lifecycle.process)
    implementation(platform(libs.compose.bom))
    implementation(libs.compose.ui)
    implementation(libs.compose.ui.graphics)
    implementation(libs.compose.ui.tooling.preview)
    implementation(libs.compose.foundation)
    implementation(libs.compose.animation)
    implementation(libs.compose.material3)
    implementation(libs.compose.icons.extended)
    implementation(libs.maps.compose)
    implementation(libs.play.services.maps)
    implementation(libs.play.services.location)
    implementation(libs.glance.appwidget)
    implementation(libs.glance.material3)
    implementation(libs.datastore.preferences)
    implementation(libs.androidx.browser)
    implementation(libs.androidx.fragment)
    implementation(libs.firebase.messaging)
    implementation(libs.work.runtime)
    debugImplementation(libs.compose.ui.tooling)
    testImplementation(libs.junit)
}
