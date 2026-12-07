import com.android.build.api.variant.HostTestBuilder

plugins {
  alias(libs.plugins.android.library)
  alias(libs.plugins.kotlin.serialization)
  alias(libs.plugins.ksp)
  alias(libs.plugins.room)
}

// `mise run server` as the emulator reaches it on this computer; another port with
// -PpochicalServer=http://10.0.2.2:<port>, for a server beside another checkout's.
val localServer = providers.gradleProperty("pochicalServer").orElse("http://10.0.2.2:8787").get()

// The app's release builds the Baseline Profile plugin makes (build.gradle.kts).
@Suppress("UNCHECKED_CAST") val profileBuildTypes = rootProject.extra["profileBuildTypes"] as List<String>

android {
  namespace = "app.pochical.kit"
  compileSdk = libs.versions.compileSdk.get().toInt()
  compileSdkMinor = libs.versions.compileSdkMinor.get().toInt()
  defaultConfig {
    minSdk = libs.versions.minSdk.get().toInt()
    testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    // The server an instrumented test signs in to.
    testInstrumentationRunnerArguments["server"] = localServer
  }
  buildFeatures {
    buildConfig = true
  }
  buildTypes {
    // A debug build talks to `mise run server` on the computer the emulator
    // runs on, as an iOS Debug build in the simulator does.
    debug {
      buildConfigField("String", "SERVER", "\"$localServer\"")
    }
    release {
      buildConfigField("String", "SERVER", "\"https://api.pochical.app\"")
    }
    // The release builds the Baseline Profile plugin makes for :baselineprofile's journeys and
    // benchmarks, which sign in and make a group: on the emulator, against `mise run server` too,
    // over plain HTTP as the debug build's manifest allows.
    for (name in profileBuildTypes) {
      create(name) {
        initWith(getByName("release"))
        matchingFallbacks += "release"
        buildConfigField("String", "SERVER", "\"$localServer\"")
      }
    }
  }
  sourceSets {
    for (name in profileBuildTypes) {
      named(name) {
        manifest.srcFile("src/debug/AndroidManifest.xml")
        res.directories.add("src/debug/res")
      }
    }
  }
  testOptions {
    unitTests.isIncludeAndroidResources = true
  }
}

// The profile builds' unit tests would be the release ones again.
androidComponents {
  beforeVariants { variant ->
    if (variant.buildType in profileBuildTypes) variant.hostTests[HostTestBuilder.UNIT_TEST_TYPE]?.enable = false
  }
}

// The schema each database version had, written as Room builds it, which
// its auto-migrations are written from: CI fails when building changes
// one already there, which a shape changed without its version raised
// does (AppDatabase).
room3 {
  schemaDirectory("$projectDir/schemas")
}

dependencies {
  api(project(":proto"))
  implementation(project(":design"))
  api(libs.room.runtime)
  ksp(libs.room.compiler)
  implementation(libs.okhttp)
  implementation(libs.okhttp.coroutines)
  implementation(libs.connect.kotlin.okhttp)
  implementation(libs.kotlinx.serialization.json)
  api(libs.datastore)
  implementation(libs.lifecycle.process)
  implementation(libs.work.runtime)
  implementation(libs.blockstore)
  implementation(libs.kotlinx.coroutines.play.services)

  testImplementation(libs.junit)
  testImplementation(libs.kotlinx.coroutines.test)
  testImplementation(libs.robolectric)
  testImplementation(libs.okhttp.mockwebserver)

  androidTestImplementation(libs.androidx.test.runner)
  androidTestImplementation(libs.androidx.test.junit)
  androidTestImplementation(libs.kotlinx.coroutines.test)
}

kotlin {
  jvmToolchain(libs.versions.jvm.get().toInt())
}
