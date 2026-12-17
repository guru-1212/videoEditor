plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Set by the GitHub Actions workflow when the signing secrets exist (same key as PaisaTrack/PhoneGuard).
val signingStoreFile: String? = System.getenv("SIGNING_STORE_FILE")
val runNumber: Int = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()

android {
    namespace = "com.reelstudio"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.reelstudio"
        // WebCodecs (on-device export) needs Android System WebView 94+, which updates through Play.
        minSdk = 26
        targetSdk = 35
        versionCode = runNumber
        versionName = "1.0.$runNumber"
        // yt-dlp for links ships Python per CPU type; phones are ARM (keeps the APK ~30 MB smaller).
        ndk {
            abiFilters += listOf("arm64-v8a", "armeabi-v7a")
        }
    }

    signingConfigs {
        if (signingStoreFile != null) {
            create("release") {
                storeFile = file(signingStoreFile)
                storeType = "pkcs12"
                storePassword = System.getenv("SIGNING_STORE_PASSWORD")
                keyAlias = System.getenv("SIGNING_KEY_ALIAS")
                keyPassword = System.getenv("SIGNING_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            if (signingStoreFile != null) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    buildFeatures {
        buildConfig = true
    }
    packaging {
        // youtubedl-android runs Python from the unpacked native libraries.
        jniLibs {
            useLegacyPackaging = true
        }
    }
    androidResources {
        // The web build has files and folders starting with "_" (Next.js); keep them all.
        ignoreAssetsPattern = "!.svn:!.git:!.ds_store:!*.scc:!CVS:!thumbs.db:!picasa.ini:!*~"
    }
    lint {
        checkReleaseBuilds = false
        abortOnError = false
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.webkit:webkit:1.12.1")
    // yt-dlp on the phone, to download a reference reel from a YouTube / Instagram link.
    implementation("io.github.junkfood02.youtubedl-android:library:0.18.1")

    // Uploads scheduled posts with the app closed, waiting for internet and retrying.
    implementation("androidx.work:work-runtime-ktx:2.10.0")

    testImplementation("junit:junit:4.13.2")
}
