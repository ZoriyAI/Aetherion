#!/usr/bin/env python3
"""Maintainer-only evidence capture; never invoked by builds or used to approve new versions automatically."""
import hashlib
import io
import json
import pathlib
import urllib.request
import xml.etree.ElementTree as ET
import zipfile

BASE = pathlib.Path(__file__).resolve().parent
CACHE = pathlib.Path.home() / '.gradle/caches/modules-2/files-2.1'
CENTRAL = 'https://repo.maven.apache.org/maven2/'
NS = {'m': 'http://maven.apache.org/POM/4.0.0'}
ARTIFACTS = [
 ('org.jetbrains.kotlin:kotlin-stdlib:2.1.21', ['Apache-2.0'], 'JetBrains s.r.o. and Kotlin contributors'),
 ('org.jetbrains:annotations:13.0', ['Apache-2.0'], 'JetBrains s.r.o.'),
 ('org.xerial:sqlite-jdbc:3.53.4.0', ['Apache-2.0', 'BSD-2-Clause'], 'Xerial contributors; David Crawshaw (Zentus), copyright 2006. Bundled SQLite is public-domain upstream code.'),
 ('org.flywaydb:flyway-core:11.8.2', ['Apache-2.0'], 'Red Gate Software Ltd, copyright 2010-2025'),
 ('com.fasterxml.jackson.core:jackson-annotations:2.18.3', ['Apache-2.0'], 'Tatu Saloranta and the Jackson contributors'),
 ('com.fasterxml.jackson.core:jackson-core:2.18.3', ['Apache-2.0', 'MIT', 'BSD-2-Clause'], 'Tatu Saloranta and Jackson contributors; Werner Randelshofer; Daniel Lemire; fast_float authors; Tim Buktu. Select Apache-2.0 for the dual-licensed fast_double_parser; see retained exact upstream README and LICENSE.'),
 ('com.fasterxml.jackson.core:jackson-databind:2.18.3', ['Apache-2.0'], 'Tatu Saloranta and the Jackson contributors'),
 ('com.fasterxml.jackson.dataformat:jackson-dataformat-yaml:2.18.3', ['Apache-2.0'], 'FasterXML and the Jackson contributors'),
 ('com.networknt:json-schema-validator:1.5.9', ['Apache-2.0'], 'Network New Technologies Inc., copyright 2016; project contributors'),
 ('com.ethlo.time:itu:1.14.0', ['Apache-2.0'], 'Morten Haraldsen (ethlo), copyright 2017'),
 ('org.yaml:snakeyaml:2.3', ['Apache-2.0'], 'Andrey Somov, Alexander Maslov and the SnakeYAML contributors; developers identified by the exact release POM.'),
 ('org.slf4j:slf4j-api:2.0.17', ['MIT'], 'QOS.ch and SLF4J contributors; exact copyright in bundled license'),
 ('com.ibm.icu:icu4j:78.3', ['Unicode-3.0'], 'Unicode, Inc. and ICU contributors; all ICU third-party notices retained in full. GPL build-script sections explicitly apply only to ICU4C files absent from this ICU4J JAR.'),
]

def sha(data):
 return hashlib.sha256(data).hexdigest()

def download(url):
 with urllib.request.urlopen(url, timeout=40) as response:
  return response.read()

def store(relative, data, source, role, distribute):
 path = BASE / relative
 path.parent.mkdir(parents=True, exist_ok=True)
 if path.exists() and path.read_bytes() != data:
  raise RuntimeError('Immutable evidence differs: ' + str(path))
 path.write_bytes(data)
 return {'path':relative,'sha256':sha(data),'source':source,'role':role,'distribute':distribute}

def pom_evidence(coordinate):
 g,a,v = coordinate.split(':')
 u = CENTRAL + g.replace('.','/') + '/' + a + '/' + v + '/' + a + '-' + v + '.pom'
 data = download(u)
 entry = store('evidence/'+coordinate.replace(':','_')+'.pom',data,u,'Maven POM',False)
 r = ET.fromstring(data)
 names = [x.findtext('m:name',namespaces=NS) for x in r.findall('m:licenses/m:license',NS)]
 if names:
  return [entry],entry['path'],names
 parent = r.find('m:parent',NS)
 if parent is None:
  raise RuntimeError('No declared or inherited license for '+coordinate)
 pc=':'.join(parent.findtext('m:'+x,namespaces=NS) for x in ('groupId','artifactId','version'))
 entries,lp,ln=pom_evidence(pc)
 return [entry]+entries,lp,ln

records=[]
for coord,licenses,attribution in ARTIFACTS:
 g,a,v=coord.split(':')
 matches=list((CACHE/g/a/v).glob('*/*.jar'))
 if len(matches)!=1:
  raise RuntimeError('Expected one cached binary for '+coord)
 jar=matches[0]
 binary=jar.read_bytes()
 jar_url=CENTRAL+g.replace('.','/')+'/'+a+'/'+v+'/'+jar.name
 # Independently compare exact cache bytes to Maven Central digest; never trust a filename alone.
 remote_sha=sha(download(jar_url))
 if sha(binary)!=remote_sha:
  raise RuntimeError('Cached binary differs from Maven Central '+coord)
 evidence,license_pom,names=pom_evidence(coord)
 evidence.append(store('evidence/'+coord.replace(':','_')+'.jar.sha256',(remote_sha+'\n').encode(),jar_url,'Independent Maven Central binary SHA-256',False))
 z=zipfile.ZipFile(io.BytesIO(binary))
 for n in sorted(z.namelist()):
  name=n.rsplit('/',1)[-1].lower()
  if not n.endswith('/') and not n.endswith('.class') and any(k in name for k in ('license','notice','copyright','copying')):
   evidence.append(store('texts/'+coord.replace(':','_')+'/'+n.replace('/','__'),z.read(n),jar_url+'!/'+n,'Bundled license or notice',True))
 apache='https://www.apache.org/licenses/LICENSE-2.0.txt'
 # Most jars carry no license. Include the complete standard text, not merely a POM link.
 if 'Apache-2.0' in licenses:
  evidence.append(store('texts/Apache-2.0.txt',download(apache),apache,'Complete Apache-2.0 terms',True))
 if coord.startswith('com.ibm.icu:'):
  u='https://raw.githubusercontent.com/unicode-org/icu/release-78.3/LICENSE'
  evidence.append(store('texts/ICU4J-78.3-LICENSE.txt',download(u),u,'Complete ICU release license including every third-party section',True))
 if coord.startswith('org.jetbrains.kotlin:kotlin-stdlib'):
  for name in ['COPYRIGHT.txt','NOTICE.txt']:
   u='https://raw.githubusercontent.com/JetBrains/kotlin/v2.1.21/license/'+name
   evidence.append(store('texts/kotlin-2.1.21-'+name,download(u),u,'Kotlin release attribution',True))
 if coord.startswith('com.ethlo.time:'):
  u='https://raw.githubusercontent.com/ethlo/itu/v1.14.0/LICENSE'
  evidence.append(store('texts/itu-1.14.0-LICENSE.txt',download(u),u,'Complete ITU release license',True))
 if coord.startswith('com.fasterxml.jackson.core:jackson-core:'):
  u=CENTRAL+'ch/randelshofer/fastdoubleparser/1.0.90/fastdoubleparser-1.0.90-sources.jar'
  fdp=zipfile.ZipFile(io.BytesIO(download(u)))
  evidence.append(store('texts/FastDoubleParser-1.0.90-MIT-LICENSE.txt',fdp.read('META-INF/LICENSE'),u+'!/META-INF/LICENSE','Actual shaded dependency MIT copyright and license',True))
  base='https://raw.githubusercontent.com/lemire/fast_double_parser/07d9189a8fb815fe800cb15ca022e7a07093236e/'
  for name in ['README.md','LICENSE']:
   evidence.append(store('texts/fast_double_parser-07d9189-'+name+'.txt',download(base+name),base+name,'Exact bundled NOTICE target; Apache-2.0 selected from explicit dual grant',True))
 records.append({'coordinate':coord,'artifactFile':jar.name,'artifactSha256':sha(binary),'artifactSource':jar_url,'licenseIds':licenses,'attribution':attribution,'licensePom':license_pom,'declaredLicenseNames':names,'evidence':evidence})
 print(coord,licenses,'verified',len(evidence),'documents',flush=True)
(BASE/'reviewed-runtime.json').write_text(json.dumps({'schemaVersion':1,'scope':':server-app:runtimeClasspath external binary artifacts; exact version and artifact SHA admission','artifacts':records},indent=2,ensure_ascii=False)+'\n')
