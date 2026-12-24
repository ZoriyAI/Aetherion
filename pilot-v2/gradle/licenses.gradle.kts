import groovy.json.JsonSlurper
import org.gradle.api.GradleException
import org.gradle.api.artifacts.component.ModuleComponentIdentifier
import org.gradle.api.artifacts.component.ProjectComponentIdentifier
import org.gradle.api.distribution.DistributionContainer
import java.io.File
import java.security.MessageDigest
import java.util.zip.ZipFile
import javax.xml.parsers.DocumentBuilderFactory
import org.w3c.dom.Element

// Offline admission policy around Gradle resolution; unknown licenses and changed artifacts fail closed.
data class LicenseEvidence(
    val path: String, val sha256: String, val source: String, val role: String, val distribute: Boolean,
)

data class RuntimeLicenseReview(
    val coordinate: String, val artifactFile: String, val artifactSha256: String, val artifactSource: String,
    val licenseIds: List<String>, val attribution: String, val licensePom: String,
    val declaredLicenseNames: List<String>, val evidence: List<LicenseEvidence>,
)

fun licenseObject(value: Any?): Map<*, *> = value as? Map<*, *> ?: throw GradleException("Malformed license review object")
fun licenseStrings(value: Any?): List<String> = (value as? List<*>)?.map {
    it as? String ?: throw GradleException("Malformed license string")
} ?: throw GradleException("Missing license list")
fun Map<*, *>.licenseString(key: String): String = this[key] as? String ?: throw GradleException("Missing license field $key")
fun licenseHash(file: File): String = MessageDigest.getInstance("SHA-256").let { digest ->
    file.inputStream().use { stream ->
        val buffer = ByteArray(8192)
        var count = stream.read(buffer)
        while (count >= 0) {
            digest.update(buffer, 0, count)
            count = stream.read(buffer)
        }
    }
    digest.digest().joinToString("") { "%02x".format(it) }
}

fun readLicenseReviews(file: File): List<RuntimeLicenseReview> {
    val root = licenseObject(JsonSlurper().parse(file))
    if (root["schemaVersion"] != 1) throw GradleException("Unsupported license review schema")
    return (root["artifacts"] as? List<*> ?: throw GradleException("Missing reviewed artifacts")).map { entry ->
        val row = licenseObject(entry)
        RuntimeLicenseReview(
            row.licenseString("coordinate"), row.licenseString("artifactFile"), row.licenseString("artifactSha256"),
            row.licenseString("artifactSource"), licenseStrings(row["licenseIds"]), row.licenseString("attribution"),
            row.licenseString("licensePom"), licenseStrings(row["declaredLicenseNames"]),
            (row["evidence"] as? List<*> ?: throw GradleException("Missing license evidence")).map { item ->
                val evidence = licenseObject(item)
                LicenseEvidence(
                    evidence.licenseString("path"), evidence.licenseString("sha256"), evidence.licenseString("source"),
                    evidence.licenseString("role"), evidence["distribute"] as? Boolean ?: false,
                )
            },
        )
    }
}
fun licenseFile(root: File, path: String): File {
    val result = File(root, path).canonicalFile
    if (!result.toPath().startsWith(root.canonicalFile.toPath()) || !result.isFile) {
        throw GradleException("Missing or escaping license evidence: $path")
    }
    return result
}
fun licensePomElement(file: File): Element {
    val factory = DocumentBuilderFactory.newInstance()
    factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true)
    factory.setFeature("http://xml.org/sax/features/external-general-entities", false)
    factory.setFeature("http://xml.org/sax/features/external-parameter-entities", false)
    return factory.newDocumentBuilder().parse(file).documentElement
}

fun Element.directLicenseText(name: String): String? = (0 until childNodes.length)
    .map { childNodes.item(it) }.filterIsInstance<Element>().firstOrNull { it.tagName == name }?.textContent?.trim()

fun effectivePomLicenses(root: File, review: RuntimeLicenseReview, first: LicenseEvidence): Pair<String, List<String>> {
    var current = first
    val visited = mutableSetOf<String>()
    while (visited.add(current.path)) {
        val pom = licensePomElement(licenseFile(root, current.path))
        val declarations = pom.getElementsByTagName("licenses").item(0) as? Element
        if (declarations != null) {
            val licenses = declarations.getElementsByTagName("license")
            return current.path to (0 until licenses.length).map {
                (licenses.item(it) as Element).directLicenseText("name") ?: throw GradleException("Unnamed POM license")
            }
        }
        val parent = pom.getElementsByTagName("parent").item(0) as? Element ?: throw GradleException("Missing license inheritance")
        val group = parent.directLicenseText("groupId") ?: throw GradleException("Missing parent group")
        val artifact = parent.directLicenseText("artifactId") ?: throw GradleException("Missing parent artifact")
        val version = parent.directLicenseText("version") ?: throw GradleException("Missing parent version")
        val source = "https://repo.maven.apache.org/maven2/${group.replace('.', '/')}/$artifact/$version/$artifact-$version.pom"
        current = review.evidence.firstOrNull { it.source == source } ?: throw GradleException("Unverified parent license POM")
    }
    throw GradleException("Cyclic POM license inheritance")
}

fun verifyLicenseEvidence(root: File, review: RuntimeLicenseReview, binary: File) {
    val parts = review.coordinate.split(':')
    if (parts.size != 3 || review.attribution.isBlank() || review.licenseIds.isEmpty()) {
        throw GradleException("Incomplete reviewed identity: ${review.coordinate}")
    }
    val expectedUrl = "https://repo.maven.apache.org/maven2/${parts[0].replace('.', '/')}/${parts[1]}/${parts[2]}/${review.artifactFile}"
    if (review.artifactSource != expectedUrl || binary.name != review.artifactFile || licenseHash(binary) != review.artifactSha256) {
        throw GradleException("Unreviewed artifact bytes or source: ${review.coordinate}")
    }
    review.evidence.forEach { evidence ->
        val file = licenseFile(root, evidence.path)
        if (file.length() == 0L || licenseHash(file) != evidence.sha256 || !evidence.source.startsWith("https://")) {
            throw GradleException("Changed or incomplete license evidence: ${review.coordinate}: ${evidence.path}")
        }
        val marker = evidence.source.indexOf("!/")
        if (marker >= 0 && evidence.source.substring(0, marker) == expectedUrl) {
            val embedded = ZipFile(binary).use { zip ->
                val item = zip.getEntry(evidence.source.substring(marker + 2))
                    ?: throw GradleException("Missing bundled license: ${evidence.source}")
                zip.getInputStream(item).use { it.readBytes() }
            }
            if (!embedded.contentEquals(file.readBytes())) throw GradleException("Bundled license evidence differs")
        }
    }
    val artifactPom = review.evidence.firstOrNull { it.source == expectedUrl.removeSuffix(".jar") + ".pom" }
        ?: throw GradleException("Missing exact-coordinate Maven POM: ${review.coordinate}")
    val document = licensePomElement(licenseFile(root, artifactPom.path))
    val parent = document.getElementsByTagName("parent").item(0) as? Element
    val pomCoordinate = listOf(
        document.directLicenseText("groupId") ?: parent?.directLicenseText("groupId"),
        document.directLicenseText("artifactId"),
        document.directLicenseText("version") ?: parent?.directLicenseText("version"),
    ).joinToString(":")
    if (pomCoordinate != review.coordinate) throw GradleException("POM coordinate mismatch: ${review.coordinate}")
    val effective = effectivePomLicenses(root, review, artifactPom)
    if (effective.first != review.licensePom || effective.second != review.declaredLicenseNames || effective.second.isEmpty()) {
        throw GradleException("POM license declaration or inheritance mismatch")
    }
    if (review.evidence.none { it.distribute }) throw GradleException("Missing full license and attribution texts")
}

val licenseRoot = rootProject.layout.projectDirectory.dir("licenses").asFile
val licensePolicyFile = File(licenseRoot, "policy.json")
val licenseReviewFile = File(licenseRoot, "reviewed-runtime.json")
val noticeOutput = rootProject.layout.buildDirectory.file("generated/licenses/THIRD-PARTY-NOTICES.txt")
val licenseReport = rootProject.layout.buildDirectory.file("reports/licenses/runtime-license-report.txt")

fun checkedRuntimeLicenses(): List<Pair<RuntimeLicenseReview, File>> {
    val policy = licenseObject(JsonSlurper().parse(licensePolicyFile))
    val allowedLicenses = licenseStrings(policy["allowedLicenses"]).toSet()
    val dataLicenses = licenseStrings(policy["dataOnlyLicenses"]).toSet()
    if (allowedLicenses.intersect(dataLicenses).isNotEmpty() || allowedLicenses.any { it.contains("GPL", ignoreCase = true) }) {
        throw GradleException("Invalid software/data license policy")
    }
    val aliases = licenseObject(policy["pomLicenseAliases"])
    val reviews = readLicenseReviews(licenseReviewFile)
    reviews.forEach { review ->
        review.declaredLicenseNames.forEach { declaration ->
            val normalized = aliases[declaration] as? String
                ?: throw GradleException("Unknown POM license declaration: ${review.coordinate}: $declaration")
            if (normalized !in review.licenseIds || normalized !in allowedLicenses) {
                throw GradleException("POM license and selected software license disagree: ${review.coordinate}")
            }
        }
    }
    if (reviews.map { it.coordinate }.distinct().size != reviews.size) throw GradleException("Duplicate license reviews")
    val byCoordinate = reviews.associateBy { it.coordinate }
    val runtime = project(":server-app").configurations.getByName("runtimeClasspath")
    val artifacts = runtime.incoming.artifactView {
        componentFilter { it !is ProjectComponentIdentifier }
    }.artifacts.artifacts
    if (artifacts.isEmpty()) throw GradleException("Empty production runtime; refusing a vacuous license PASS")
    val runtimeModules = artifacts.mapNotNull { it.id.componentIdentifier as? ModuleComponentIdentifier }
        .map { "${it.group}:${it.module}" }.toSet()
    val missingRequired = licenseStrings(policy["requiredRuntimeComponents"]).filter { it !in runtimeModules }
    if (missingRequired.isNotEmpty()) throw GradleException("Missing required production components: $missingRequired")
    return artifacts.map { artifact ->
        val id = artifact.id.componentIdentifier as? ModuleComponentIdentifier
            ?: throw GradleException("Unreviewed runtime file dependency: ${artifact.id}")
        val coordinate = "${id.group}:${id.module}:${id.version}"
        val review = byCoordinate[coordinate] ?: throw GradleException("Unreviewed production dependency: $coordinate")
        val denied = review.licenseIds.filter { it !in allowedLicenses || it in dataLicenses || it.contains("GPL", ignoreCase = true) }
        if (denied.isNotEmpty()) throw GradleException("Disallowed software license for $coordinate: $denied")
        verifyLicenseEvidence(licenseRoot, review, artifact.file)
        review to artifact.file
    }.sortedBy { it.first.coordinate }
}

val licenseGate = tasks.register("licenseGate") {
    group = "verification"
    description = "Fail closed on unreviewed, changed or disallowed production runtime dependencies and licenses."
    inputs.dir(licenseRoot)
    outputs.file(licenseReport)
    outputs.upToDateWhen { false }
    doLast {
        val report = licenseReport.get().asFile
        report.parentFile.mkdirs()
        report.writeText("CHECKING :server-app:runtimeClasspath\n")
        try {
            val checked = checkedRuntimeLicenses()
            report.writeText("PASS :server-app:runtimeClasspath ${checked.size} external artifacts\n" + checked.joinToString("\n") {
                "${it.first.coordinate}\t${it.first.licenseIds.joinToString(" AND ")}\t${it.first.artifactSha256}"
            } + "\n")
            logger.lifecycle("licenseGate PASS: ${checked.size} exact production artifacts; all transitives reviewed")
        } catch (failure: Exception) {
            report.writeText("FAIL :server-app:runtimeClasspath\n${failure.message}\n")
            throw failure
        }
    }
}

val thirdPartyNotices = tasks.register("thirdPartyNotices") {
    group = "distribution"
    description = "Generate exact-runtime third-party attribution and complete license texts for distribution."
    dependsOn(licenseGate)
    inputs.dir(licenseRoot)
    outputs.file(noticeOutput)
    outputs.upToDateWhen { false }
    doLast {
        val checked = checkedRuntimeLicenses()
        val content = buildString {
            appendLine("Aetherion Pilot 2.0 - Third-party notices")
            appendLine("Scope: shipped external :server-app:runtimeClasspath binaries, including transitive and shaded components.")
            appendLine("Data licenses are separate; CC-BY-4.0 does not authorize software artifacts.")
            checked.forEach { (review, _) ->
                appendLine("\n================================================================================")
                appendLine(review.coordinate)
                appendLine("Selected licenses: ${review.licenseIds.joinToString(" AND ")}")
                appendLine("Attribution: ${review.attribution}")
                appendLine("Binary source: ${review.artifactSource}")
                appendLine("Binary SHA-256: ${review.artifactSha256}")
                review.evidence.filter { it.distribute }.forEach { evidence ->
                    appendLine("\n--- ${evidence.role}: ${evidence.path} ---")
                    appendLine("Source: ${evidence.source}")
                    appendLine("Text SHA-256: ${evidence.sha256}\n")
                    appendLine(licenseFile(licenseRoot, evidence.path).readText(Charsets.UTF_8))
                }
            }
        }
        val output = noticeOutput.get().asFile
        output.parentFile.mkdirs()
        output.writeText(content, Charsets.UTF_8)
        logger.lifecycle("Wrote ${output.name}: ${checked.size} runtime artifacts with complete retained notices")
    }
}

project(":server-app").plugins.withId("application") {
    project(":server-app").extensions.configure<DistributionContainer> {
        named("main") { contents.from(thirdPartyNotices) }
    }
}
