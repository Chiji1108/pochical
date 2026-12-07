import com.android.build.api.variant.HostTestBuilder

plugins {
  alias(libs.plugins.android.application)
  alias(libs.plugins.kotlin.compose)
  alias(libs.plugins.kotlin.serialization)
  alias(libs.plugins.metro)
  // The Firebase project the notifications come through, from app/google-services.json: Firebase's
  // console gives it for app.pochical, it holds no secret, and it is checked in.
  alias(libs.plugins.google.services)
  // The Baseline Profile and startup profile :baselineprofile generates, checked in under
  // src/release/generated (AGENTS.md, Android).
  alias(libs.plugins.baselineprofile)
  // ライセンス's list: each variant's resolved libraries and their licenses, which the build writes
  // into its res/raw/aboutlibraries.json, so it never drifts from what the app ships.
  alias(libs.plugins.aboutlibraries)
}

// The version people see is the iOS app's: one MARKETING_VERSION for the
// app and its widgets. Each store's build number comes from its own CI.
val marketingVersion =
  providers
    .fileContents(rootProject.layout.projectDirectory.file("../ios/Pochical/Pochical.xcodeproj/project.pbxproj"))
    .asText
    .map { pbxproj ->
      Regex("""MARKETING_VERSION = ([^;]+);""")
        .findAll(pbxproj)
        .map { it.groupValues[1] }
        .toSet()
        .singleOrNull() ?: error("The iOS targets' MARKETING_VERSION must be one version")
    }

// Credential Manager asks Google for ID tokens for the Web client, the
// audience the server checks (spec/sync-protocol.md, Signing in): the first
// of the server's GOOGLE_CLIENT_IDS. Google knows the app itself by its
// Android OAuth clients, its package and signing certificates', in the same
// Google Cloud project, which the app never names.
val googleWebClientId =
  providers
    .fileContents(rootProject.layout.projectDirectory.file("../server/wrangler.jsonc"))
    .asText
    .map { wrangler ->
      Regex(""""GOOGLE_CLIENT_IDS":\s*\[\s*"([^"]+)"""").find(wrangler)?.groupValues?.get(1)
        ?: error("The server's GOOGLE_CLIENT_IDS must name the Web client first")
    }

android {
  namespace = "app.pochical"
  compileSdk = libs.versions.compileSdk.get().toInt()
  compileSdkMinor = libs.versions.compileSdkMinor.get().toInt()
  defaultConfig {
    applicationId = "app.pochical"
    minSdk = libs.versions.minSdk.get().toInt()
    targetSdk = libs.versions.compileSdk.get().toInt()
    versionCode = providers.gradleProperty("pochicalVersionCode").orElse("1").get().toInt()
    versionName = marketingVersion.get()
    buildConfigField("String", "GOOGLE_WEB_CLIENT_ID", "\"${googleWebClientId.get()}\"")
    testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
  }
  buildFeatures {
    buildConfig = true
  }
  signingConfigs {
    // Play's upload key never enters the repository: CI passes it as
    // ORG_GRADLE_PROJECT_* variables, a computer in ~/.gradle/gradle.properties.
    if (providers.gradleProperty("pochicalUploadStoreFile").isPresent) {
      create("upload") {
        storeFile = file(providers.gradleProperty("pochicalUploadStoreFile").get())
        storePassword = providers.gradleProperty("pochicalUploadStorePassword").get()
        keyAlias = providers.gradleProperty("pochicalUploadKeyAlias").get()
        keyPassword = providers.gradleProperty("pochicalUploadKeyPassword").get()
      }
    }
  }
  buildTypes {
    release {
      isMinifyEnabled = true
      isShrinkResources = true
      proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
      // Without the upload key, the debug key signs, so the minified build
      // installs on any computer. Play refuses that bundle: it accepts
      // only the upload key it was given.
      signingConfig = signingConfigs.findByName("upload") ?: signingConfigs.getByName("debug")
    }
  }
  testOptions {
    unitTests.isIncludeAndroidResources = true
  }
}

dependencies {
  implementation(project(":design"))
  implementation(project(":kit"))
  implementation(project(":proto"))
  implementation(platform(libs.compose.bom))
  implementation(libs.compose.material3)
  implementation(libs.compose.material3.navigation.suite)
  implementation(libs.activity.compose)
  implementation(libs.navigation3.runtime)
  implementation(libs.navigation3.ui)
  implementation(libs.material3.adaptive.navigation3)
  implementation(libs.metrox.android)
  implementation(libs.kotlinx.serialization.json)
  implementation(libs.datastore)
  implementation(libs.splashscreen)
  implementation(libs.lifecycle.runtime.compose)
  implementation(libs.lifecycle.process)
  implementation(libs.credentials)
  implementation(libs.credentials.play.services.auth)
  implementation(libs.googleid)
  implementation(libs.browser)
  implementation(libs.review)
  implementation(libs.emojipicker)
  implementation(libs.reorderable)
  implementation(libs.coil.compose)
  implementation(libs.coil.svg)
  implementation(libs.coil.gif)
  implementation(libs.telephoto.zoomable.image.coil3)
  implementation(libs.telephoto.flick)
  implementation(libs.zxing.core)
  implementation(libs.camerax.camera2)
  implementation(libs.camerax.lifecycle)
  implementation(libs.camerax.view)
  implementation(libs.camerax.mlkit)
  implementation(libs.mlkit.barcode)
  implementation(libs.kotlinx.coroutines.play.services)
  implementation(libs.glance.appwidget)
  implementation(platform(libs.firebase.bom))
  implementation(libs.firebase.messaging)
  implementation(libs.profileinstaller)
  implementation(libs.aboutlibraries.core)
  baselineProfile(project(":baselineprofile"))

  testImplementation(libs.junit)
  testImplementation(libs.kotlinx.coroutines.test)
  testImplementation(libs.robolectric)
  // AppleWebSignIn, made in the tests as the kit makes it.
  testImplementation(libs.okhttp)
  testImplementation(libs.compose.ui.test.junit4)
  debugImplementation(libs.compose.ui.test.manifest)

  androidTestImplementation(libs.androidx.test.runner)
  androidTestImplementation(libs.androidx.test.junit)
  androidTestImplementation(project(":walk"))
}

aboutLibraries {
  collect {
    // What the app carries that no dependency brings: Material Symbols' drawables.
    configPath = file("aboutlibraries")
  }
}

baselineProfile {
  // Generated on a device by hand, never by a build: CI has none.
  automaticGenerationDuringBuild = false
  // The startup profile too, which lays the start's classes out first in the dex files.
  dexLayoutOptimization = true
}

@Suppress("UNCHECKED_CAST") val profileBuildTypes = rootProject.extra["profileBuildTypes"] as List<String>

androidComponents {
  beforeVariants { variant ->
    // A build type :kit does not declare would take its release, which talks to production.
    check(variant.buildType in listOf("debug", "release") + profileBuildTypes) {
      "The build type ${variant.buildType} needs its server in :kit, as profileBuildTypes (build.gradle.kts)"
    }
    // The profile builds' unit tests would be the release ones again.
    if (variant.buildType in profileBuildTypes) variant.hostTests[HostTestBuilder.UNIT_TEST_TYPE]?.enable = false
  }
}

kotlin {
  jvmToolchain(libs.versions.jvm.get().toInt())
}
