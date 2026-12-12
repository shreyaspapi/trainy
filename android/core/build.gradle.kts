// Trainy's logic without Android: models, the backend client and everything that
// turns backend data into what the screens show. A port of Sources/TrainyCore;
// its tests are ported from Tests/TrainyCoreTests and run on any JVM:
//
//     ./gradlew :core:test
plugins {
    alias(libs.plugins.kotlin.jvm)
    alias(libs.plugins.kotlin.serialization)
}

kotlin { jvmToolchain(17) }

dependencies {
    api(libs.kotlinx.coroutines.core)
    api(libs.kotlinx.serialization.json)
    api(libs.okhttp)
    testImplementation(libs.junit)
    testImplementation(libs.kotlin.test)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.okhttp.mockwebserver)
}

tasks.test {
    // LiveBackendTests hit api.trainy.co.in; run them with -Ptrainy.live=1.
    if (!project.hasProperty("trainy.live")) exclude("**/LiveBackend*")
    testLogging { events("failed"); exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL }
}
