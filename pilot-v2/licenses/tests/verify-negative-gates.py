#!/usr/bin/env python3
"""Run source-policy and dependency regressions in one retained isolated Gradle fixture."""
import copy
import json
import pathlib
import shutil
import subprocess
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[2]
FIXTURE = pathlib.Path(tempfile.mkdtemp(prefix='aetherion-license-gates-'))
(FIXTURE/'settings.gradle.kts').write_text('rootProject.name = "license-gate-contract"\ninclude(":server-app")\n')
(FIXTURE/'server-app').mkdir()
(FIXTURE/'build.gradle.kts').write_text('allprojects { repositories { mavenCentral() } }\napply(from = '+json.dumps(str(ROOT/'gradle/licenses.gradle.kts'))+')\n')
for directory in ['texts','evidence']:
 shutil.copytree(ROOT/'licenses'/directory,FIXTURE/'licenses'/directory)
policy = json.loads((ROOT/'licenses/policy.json').read_text())
manifest = json.loads((ROOT/'licenses/reviewed-runtime.json').read_text())
(FIXTURE/'licenses/policy.json').write_text(json.dumps(policy))
base = [
 'org.jetbrains.kotlin:kotlin-stdlib:2.1.21', 'org.xerial:sqlite-jdbc:3.53.4.0',
 'org.flywaydb:flyway-core:11.8.2', 'com.networknt:json-schema-validator:1.5.9', 'com.ibm.icu:icu4j:78.3',
]
results=[]
def run(name, expected_success, marker, change=None, dependencies=None):
 current=copy.deepcopy(manifest)
 if change:change(current)
 (FIXTURE/'licenses/reviewed-runtime.json').write_text(json.dumps(current))
 deps=base if dependencies is None else dependencies
 (FIXTURE/'server-app/build.gradle.kts').write_text('plugins { java }\ndependencies {\n'+''.join('runtimeOnly('+json.dumps(c)+')\n' for c in deps)+'}\n')
 command=[str(ROOT/'gradlew'),'-p',str(FIXTURE),'licenseGate','thirdPartyNotices','--offline','--console=plain','--max-workers=1']
 completed=subprocess.run(command,cwd=ROOT,text=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
 (FIXTURE/(name+'.log')).write_text(completed.stdout)
 passed=(completed.returncode==0)==expected_success and marker in completed.stdout
 results.append({'case':name,'passed':passed,'expectedSuccess':expected_success,'exitCode':completed.returncode,'marker':marker})
 if not passed:raise RuntimeError(name+' failed; retained evidence '+str(FIXTURE))
 print(name,'PASS',flush=True)

def add_license(license_id):
 def change(current):
  item=next(a for a in current['artifacts'] if a['coordinate']=='org.jetbrains:annotations:13.0')
  item['licenseIds'].append(license_id)
 return change
run('production-baseline',True,'13 exact production artifacts')
run('unreviewed-transitive',False,'Unreviewed production dependency:',dependencies=base+['org.junit.jupiter:junit-jupiter-api:5.13.4'])
run('gpl-rejected',False,'Disallowed software license',add_license('GPL-3.0-only'))
run('agpl-rejected',False,'Disallowed software license',add_license('AGPL-3.0-only'))
run('unknown-rejected',False,'Disallowed software license',add_license('LicenseRef-Unknown'))
run('data-grant-rejected-for-code',False,'Disallowed software license',add_license('CC-BY-4.0'))
run('required-icu-runtime',False,'Missing required production components:',dependencies=[c for c in base if not c.startswith('com.ibm.icu:')])
def wrong_hash(current):
 next(a for a in current['artifacts'] if a['coordinate']=='org.jetbrains:annotations:13.0')['artifactSha256']='0'*64
run('changed-binary-rejected',False,'Unreviewed artifact bytes or source:',wrong_hash)
text_path=FIXTURE/'licenses/texts/Apache-2.0.txt'
original=text_path.read_bytes()
text_path.write_bytes(original+b'changed evidence\n')
run('changed-license-text-rejected',False,'Changed or incomplete license evidence:')
text_path.write_bytes(original)
run('production-restored',True,'13 exact production artifacts')
notice=(FIXTURE/'build/generated/licenses/THIRD-PARTY-NOTICES.txt').read_text()
icu=(ROOT/'licenses/texts/ICU4J-78.3-LICENSE.txt').read_text()
assert icu in notice, 'ICU full release license was truncated'
assert 'Apache License 2.0 or' in notice, 'Dual-licensing decision lost its exact upstream evidence'
assert 'Copyright (c) 2006, David Crawshaw.' in notice, 'SQLite BSD attribution missing'
assert all(a['coordinate'] in notice for a in manifest['artifacts'])
for artifact in manifest['artifacts']:
 for evidence in artifact['evidence']:
  if evidence['distribute']:
   assert (ROOT/'licenses'/evidence['path']).read_text() in notice, 'Distributed text was truncated: '+evidence['path']
output={'fixture':str(FIXTURE),'cases':results,'completeIcuLicensePresent':True,'allRuntimeCoordinatesPresent':True,'status':'PASS'}
(ROOT/'licenses/verification-negative.json').write_text(json.dumps(output,indent=2)+'\n')
print('All license regressions PASS; retained fixture:',FIXTURE)
