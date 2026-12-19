import java.util.Properties
import java.io.FileInputStream
import org.gradle.api.GradleException

plugins {
    id("com.android.application")
    id("kotlin-android")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

// Load signing config from gitignored android/key.properties
val keystorePropertiesFile = rootProject.file("key.properties")
val keystoreProperties = Properties()
if (keystorePropertiesFile.exists()) {
    FileInputStream(keystorePropertiesFile).use { keystoreProperties.load(it) }
}

// Load non-committed local properties / env overrides (e.g. MAPS_API_KEY)
val localPropertiesFile = rootProject.file("local.properties")
val localProperties = Properties()
if (localPropertiesFile.exists()) {
    FileInputStream(localPropertiesFile).use { localProperties.load(it) }
}
val mapsApiKey: String =
    System.getenv("MAPS_API_KEY")
        ?: localProperties.getProperty("MAPS_API_KEY")
        ?: ""

android {
    namespace = "com.kissanmithar.app"
    compileSdk = maxOf(flutter.compileSdkVersion, 36)
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = JavaVersion.VERSION_17.toString()
    }

    defaultConfig {
        applicationId = "com.kissanmithar.app"
        minSdk = 24 // Supports Android 7+ (API 24) and modern low-RAM devices
        targetSdk = maxOf(flutter.targetSdkVersion, 36)
        versionCode = flutter.versionCode
        versionName = flutter.versionName
        manifestPlaceholders["mapsApiKey"] = mapsApiKey
    }

    signingConfigs {
        if (keystorePropertiesFile.exists()) {
            create("release") {
                val alias = keystoreProperties.getProperty("keyAlias")
                val keyPass = keystoreProperties.getProperty("keyPassword")
                val storePath = keystoreProperties.getProperty("storeFile")
                val storePass = keystoreProperties.getProperty("storePassword")
                if (alias.isNullOrBlank() || keyPass.isNullOrBlank() || storePath.isNullOrBlank() || storePass.isNullOrBlank()) {
                    throw GradleException("android/key.properties is incomplete. Required: storeFile, storePassword, keyAlias, keyPassword.")
                }
                val resolvedStoreFile = file(storePath)
                if (!resolvedStoreFile.exists()) {
                    throw GradleException("Release keystore file not found at configured storeFile path.")
                }
                keyAlias = alias
                keyPassword = keyPass
                storeFile = resolvedStoreFile
                storePassword = storePass
            }
        }
    }

    buildTypes {
        release {
            // Enable code shrinking, obfuscation, and resource shrinking
            isMinifyEnabled = true
            isShrinkResources = true
            ndk {
                debugSymbolLevel = "SYMBOL_TABLE"
            }
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            // Never sign release artifacts with a debug certificate
            signingConfig = signingConfigs.findByName("release")
        }
    }
}

val isReleaseBuildRequested = gradle.startParameter.taskNames.any {
    it.contains("Release", ignoreCase = true)
}
if (isReleaseBuildRequested && !keystorePropertiesFile.exists()) {
    throw GradleException(
        "Missing android/key.properties. Production release builds require an upload keystore and must never fall back to debug signing."
    )
}

flutter {
    source = "../.."
}
