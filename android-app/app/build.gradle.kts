import java.util.Properties

plugins {
    id("com.android.application")
}

val versionProps = Properties().apply {
    val f = rootProject.file("version.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}
val appVersionCode = (versionProps.getProperty("VERSION_CODE") ?: "1").trim().toInt()
val appVersionName = (versionProps.getProperty("VERSION_NAME") ?: "1.0.0").trim()

val keystoreProps = Properties().apply {
    listOf(
        rootProject.file("local.properties"),
        file("${System.getProperty("user.home")}/.credo-keys/keystore.properties")
    ).forEach { propFile ->
        if (propFile.exists()) propFile.inputStream().use { load(it) }
    }
}
val keystorePath = (System.getenv("CREDO_KEYSTORE_PATH")
    ?: keystoreProps.getProperty("CREDO_KEYSTORE_PATH")
    ?: "${System.getProperty("user.home")}/.credo-keys/credo-release.jks").trim()
val keystoreFile = file(keystorePath)
val keystorePasswordVal = (System.getenv("CREDO_KEYSTORE_PASS")
    ?: keystoreProps.getProperty("CREDO_KEYSTORE_PASS")
    ?: "").trim()
val keyAliasVal = (System.getenv("CREDO_KEY_ALIAS")
    ?: keystoreProps.getProperty("CREDO_KEY_ALIAS")
    ?: "credo").trim()
val keyPasswordVal = (System.getenv("CREDO_KEY_PASS")
    ?: keystoreProps.getProperty("CREDO_KEY_PASS")
    ?: "").trim()
val hasReleaseSigning = keystoreFile.exists() &&
    keystorePasswordVal.isNotBlank() &&
    keyAliasVal.isNotBlank() &&
    keyPasswordVal.isNotBlank()

val generatedCredoAssetsDir = layout.buildDirectory.dir("generated/credoAssets").get().asFile

android {
    namespace = "tech.credoapp.credo"
    compileSdk = 36

    defaultConfig {
        applicationId = "tech.credoapp.credo"
        minSdk = 24
        targetSdk = 36
        versionCode = appVersionCode
        versionName = appVersionName

        buildConfigField("String", "CREDO_URL", "\"https://credoapp.tech\"")
        buildConfigField("String", "GITHUB_REPO", "\"ThePunisherBaby/credo-app\"")
    }

    flavorDimensions += "distribution"
    productFlavors {
        create("play") {
            dimension = "distribution"
            applicationId = "app.credo.do"
            buildConfigField("boolean", "IS_PLAY_STORE", "true")
            buildConfigField("boolean", "ENABLE_GITHUB_OTA", "false")
        }
        create("direct") {
            dimension = "distribution"
            buildConfigField("boolean", "IS_PLAY_STORE", "false")
            buildConfigField("boolean", "ENABLE_GITHUB_OTA", "true")
        }
    }

    bundle {
        language {
            enableSplit = false
        }
    }

    androidResources {
        noCompress += listOf("mp3", "mp4", "webp")
    }

    sourceSets {
        getByName("main") {
            assets.directories.add(generatedCredoAssetsDir.path)
        }
    }

    signingConfigs {
        if (hasReleaseSigning) {
            create("release") {
                storeFile = keystoreFile
                storePassword = keystorePasswordVal
                keyAlias = keyAliasVal
                keyPassword = keyPasswordVal
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            if (hasReleaseSigning) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
        debug {
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
        }
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
}

val syncBundledRosaryAssets by tasks.registering(Copy::class) {
    from(rootProject.file("../backend/src/assets/rosary"))
    into(File(generatedCredoAssetsDir, "rosary"))
}

tasks.named("preBuild") {
    dependsOn(syncBundledRosaryAssets)
}
