> **AI Context Header — AETHERION: Voice of Worlds (Pilot Master Kit v14.0)**  
> **Документ 6 из 20 | 3D-пайплайн: UE5 MetaHuman -> Blender .glb (блендшейпы) -> Three.js (GLSL, частицы, lip-sync, d20)**  
> **Связанные референсы:** `assets/00_style_anchor/00_original_hologram_reference.jpg`, `assets/01_character_and_branding/01_gm_elder_storyteller_face.jpg`, `assets/01_character_and_branding/02_gm_4way_setting_morph_sheet.jpg`, `assets/01_character_and_branding/03_app_icon_aetherion_and_dice_set.jpg`  
> **Точка входа проекта:** см. `README.md` и `manifest.json` в корне архива.

# 3D-пайплайн и реализация голографического ГМ: Blender -> Unreal Engine -> Three.js

Техническое руководство по созданию, анимации и интеграции голографического 3D-лица старца-рассказчика (ГМ), фона из частиц, реалтайм lip-sync и физических 3D-кубиков в мобильный прототип на **Three.js** с опорой на **Blender** и **Unreal Engine 5**.

## 1. Общая архитектура 3D-пайплайна

Чтобы получить картинку уровня AAA и при этом сохранить честные 60 FPS в мобильном браузере (Three.js), работа распределяется между инструментами так:

| Инструмент | Задача в проекте | Что выдаёт на выходе |
| :--- | :--- | :--- |
| **Unreal Engine 5 (MetaHuman)** | Быстрая генерация реалистичной старческой головы с идеальной анатомией и готовыми 52 ARKit-блендшейпами + рендер заставок/концептов | Исходная геометрия + риг эмоций, либо киношные видео-фоны для главного меню |
| **Blender** | Оптимизация под мобилку (10k–20k полигонов), настройка/чистка блендшейпов (виземы + эмоции), UV-развёртка, запекание карт, моделинг d20-кубика | Лёгкий `.glb` файл (`<= 5–8 МБ`) с Draco-сжатием и морф-таргетами |
| **Three.js (WebGL2 / WebGPU)** | Рендер лица ГМ в реальном времени на телефоне, кастомный голографический GLSL-шейдер (cyan + gold сетка), коридор частиц, lip-sync под TTS, физика 3D-кубиков | Интерактивная мобильная 3D-сцена 60 FPS |

## 2. Этап 1: Создание головы старца-рассказчика в Unreal Engine 5 (опционально) и Blender

### Вариант А — Быстрый путь через Unreal Engine 5 (MetaHuman)

1. **Сборка персонажа в MetaHuman Creator:**
   - Выберите возрастной мужской пресет (65–75 лет), настройте глубокие носогубные складки, морщины у глаз, благородные черты лица, аккуратную седую бороду и выразительные брови.
   - Скачайте модель через Quixel Bridge в UE5 с уровнем детализации **LOD2 или LOD3** (они уже значительно легче для мобилки, чем LOD0).
2. **Голографический материал в UE5 (для концептов, меню или будущего Unreal Mobile):**
   - Создайте `Material` в режиме `Translucent` или `Masked` (Unlit/Default Lit).
   - **Свечение краёв:** нода `Fresnel` (Exponent `3.0–4.5`), умноженная на цвет Cyan (`#22D3EE`).
   - **Цифровая сетка на коже:** `WorldAlignedTexture` или UV-сетка с двумя масками — тонкая голубая сетка + пятна/шум тёплого золотого цвета (`#D4A359`) через `Noise` / `Grunge Texture`.
   - **Глаза:** отдельный `Emissive`-материал на радужку (`#00E5FF`, интенсивность `4.0–8.0`), чтобы взгляд пробивался сквозь сетку.
   - **Коридор частиц на фоне:** система `Niagara` с двумя эмиттерами-плоскостями по бокам камеры, летящими к зрителю (синие и золотые квадратные спрайты).
3. **Перенос в Blender (для MVP на Three.js):** экспортируйте голову LOD2/LOD3 в `.fbx` вместе с Morph Targets (ARKit blendshapes).

### Вариант Б — Прямая сборка и оптимизация в Blender (обязательный шаг перед Three.js)

Даже если модель пришла из UE5, перед вебом её нужно «облегчить» в Blender:

1. **Геометрия и полигонаж:**
   - Целевой бюджет для мобильного Three.js: **12 000 – 20 000 треугольников** на голову и шею.
   - Борода и брови для голограммы лучше работают как **объёмные стилизованные пряди или запечённый рельеф с альфа-картами**, а не тысячи отдельных волос (волосы-карты сильно роняют FPS в WebGL).
   - Разделите меш на 2–3 материала: `Mat_FaceHologram`, `Mat_EyesGlow`, `Mat_BeardHologram`.
2. **Запекание карт (Baking):**
   - Запеките с высокополигональной модели **Normal Map** (все старческие морщины и поры), **Ambient Occlusion** и **Cavity/Curvature** — именно карта `Cavity` даст красивое золотое «потёртое» свечение в морщинах и складках, как на референсе.
   - Разрешение текстур для мобилки: `1024×1024` (формат WebP или KTX2).
3. **Настройка Shape Keys (Блендшейпы для Lip-Sync и эмоций):**
   Чтобы не тащить все 52 ARKit-ключа в мобильный браузер, оставьте **минимальный рабочий набор (16–20 Shape Keys)**:
   - *Речь (виземы):* `jawOpen`, `mouthFunnel` (звук О/У), `mouthSmileLeft/Right` (И/Е), `mouthClose` (М/Б/П), `mouthStretchLeft/Right`.
   - *Эмоции ГМ:* `browInnerUp` (задумчивость/тревога), `browDownLeft/Right` (гнев/напряжение), `cheekSquintLeft/Right` (хитрая улыбка), `eyeBlinkLeft/Right` (моргание), `noseSneer` (презрение).
   - *Сеттинг-обвес (опционально):* отдельные меши-аксессуары (`Acc_Hood`, `Acc_CyberVisor`, `Acc_Runes`), которые в Three.js включаются флагом `mesh.visible = true` под выбранный мир.
4. **Экспорт из Blender в `.glb`:**
   - `File -> Export -> glTF 2.0 (.glb)`.
   - Включите: **Shape Keys**, **Normals**, **Compression (Draco)**, формат текстур **WebP**.
   - Проверьте итоговый вес файла: идеально **3–7 МБ**.

## 3. Этап 2: Реализация в Three.js (Голограмма, Частицы, Lip-Sync, Кубики)

### 3.1. Загрузка модели и пост-обработка (Bloom)

Для свечения глаз и золотой сетки используйте `EffectComposer` + `UnrealBloomPass` (с высоким порогом `threshold: 0.75`, чтобы светились только глаза, золотые блики и частицы, а лицо не превращалось в белое пятно).

```javascript
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';

const dracoLoader = new DRACOLoader();
dracoLoader.setDecoderPath('/draco/');

const loader = new GLTFLoader();
loader.setDRACOLoader(dracoLoader);

let gmFaceMesh;
loader.load('/models/gm_elder_storyteller.glb', (gltf) => {
  const head = gltf.scene;
  head.traverse((child) => {
    if (child.isMesh && child.morphTargetInfluences) {
      gmFaceMesh = child;
      // Применяем кастомный голографический материал к лицу
      if (child.name === 'FaceMesh') {
        child.material = createHologramMaterial(child.material.normalMap);
      }
    }
  });
  scene.add(head);
});
```

### 3.2. Голографический GLSL-шейдер (Cyan + Gold сетка)

Ключ к эффекту с референса — смешение **Fresnel** (свечение контура), **процедурной квадратной сетки** (в экранных или UV-координатах) и **золотых «артефактов»** (шум Перлина / маска потёртости):

```glsl
// Фрагментный шейдер для лица ГМ (упрощённая база)
uniform float uTime;
uniform sampler2D uNoiseMap;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vViewDir;

void main() {
  // 1. Fresnel (контурное свечение)
  float fresnel = pow(1.0 - max(dot(normalize(vNormal), normalize(vViewDir)), 0.0), 2.5);

  // 2. Тонкая цифровая сетка (80x80 ячеек)
  vec2 gridUv = fract(vUv * 80.0);
  float lineX = smoothstep(0.92, 1.0, gridUv.x) + smoothstep(0.08, 0.0, gridUv.x);
  float lineY = smoothstep(0.92, 1.0, gridUv.y) + smoothstep(0.08, 0.0, gridUv.y);
  float grid = clamp(lineX + lineY, 0.0, 1.0);

  // 3. Золотые пятна-вкрапления (эффект древней голограммы)
  float goldMask = smoothstep(0.55, 0.78, texture2D(uNoiseMap, vUv * 2.5 + uTime * 0.01).r);

  vec3 cyanColor = vec3(0.18, 0.78, 0.95);
  vec3 goldColor = vec3(0.88, 0.68, 0.36);

  vec3 baseColor = mix(cyanColor, goldColor, goldMask);
  vec3 finalColor = baseColor * (0.45 + 0.55 * grid) + cyanColor * fresnel * 1.4;

  // Лёгкая бегущая строка сканирования
  float scan = sin(vUv.y * 120.0 - uTime * 3.0) * 0.06;
  gl_FragColor = vec4(finalColor + scan, 0.92);
}
```

### 3.3. Фон «Коридор данных» (60 FPS на телефоне)

Вместо тяжёлых видео-фонов сделайте **3D-туннель частиц** через `THREE.Points` (2 000 – 4 000 точек, расположенных на двух боковых плоскостях, уходящих вглубь оси `-Z`). В `requestAnimationFrame` сдвигайте `z` вперёд и возвращайте в дальнюю точку при выходе за камеру — это даёт глубокий параллакс, особенно если слегка наклонять камеру от гироскопа телефона.

### 3.4. Реалтайм Lip-Sync и эмоции от ИИ-ГМ

1. **Автоматическое моргание и «дыхание» (Idle):** каждые 3–5 секунд плавно анимируйте `eyeBlinkLeft/Right` от `0` к `1` и обратно; добавьте микро-покачивание головы по `sin(time)`, чтобы ГМ выглядел живым, пока слушает игрока.
2. **Быстрый Lip-Sync для MVP (по амплитуде звука):** подключите аудиопоток TTS к Web Audio API (`AudioContext` + `AnalyserNode`). Считайте среднюю громкость (`volume` от `0` до `1`) и плавно двигайте `jawOpen`:
   ```javascript
   const jawIndex = gmFaceMesh.morphTargetDictionary['jawOpen'];
   gmFaceMesh.morphTargetInfluences[jawIndex] = THREE.MathUtils.lerp(
     gmFaceMesh.morphTargetInfluences[jawIndex],
     audioVolume * 0.85,
     0.25
   );
   ```
3. **Продвинутый Lip-Sync (по виземам):** когда перейдёте на TTS с таймкодами фонем (например, ElevenLabs / Azure Neural TTS), сервер присылает массив `{ timeMs, viseme }` вместе со звуком, а клиент интерполирует нужный Shape Key.
4. **Эмоции по тегам от LLM:** ИИ-ГМ присылает тег `{ emotion: "smirk" }` -> клиент на 0.4 секунды плавно переводит веса `cheekSquint` и `mouthSmile` к целевым значениям.

### 3.5. Физический 3D-лоток для кубиков (d20)

1. В Blender сделайте икосаэдр (d20) с текстурой цифр и выгрузите в `.glb`.
2. Подключите физический движок **`cannon-es`** (или **`@dimforge/rapier3d-compat`**) в невидимом 3D-коробе по центру экрана.
3. Запуск броска: по свайпу пальца вверх или событию встряхивания телефона (`window.addEventListener('devicemotion', ...)`).
4. **Определение выпавшего числа:** заранее сохраните в массиве 20 векторов нормалей граней d20. Когда скорость кубика упала почти до `0`, найдите грань, чья мировая нормаль имеет максимальное скалярное произведение (`dot`) с вектором вверх `(0, 1, 0)`. Отправьте результат (или анимируйте кубик под число, уже выпавшее на сервере, для защиты от читерства в мультиплеере).
5. При столкновении кубика со стенками вызывайте `navigator.vibrate(15)` для тактильного отклика.

## 4. Оптимизация под мобильный браузер и перенос на Android (Kotlin)

- **Ограничения для 60 FPS в Three.js на телефоне:**
  - `renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))` (не рендерить в 3x/4x).
  - Отключить динамические карты теней (`shadowMap.enabled = false`) для голограммы — она светится сама.
  - Использовать текстуры `KTX2` / `WebP` не выше 1024px.
- **Плавный переезд на Android / Kotlin (v2):**
  - Так как вся 3D-графика собирается в стандартном **glTF 2.0 (`.glb`)** с **ARKit Shape Keys**, на этапе нативного Android-приложения ту же самую модель головы и кубика можно напрямую загрузить в **Google Filament / SceneView (Kotlin)** без переделки моделей и анимаций в Blender.
## 8. P0-Инвариант v7.0: Лицо ГМ ОБЯЗАНО быть живым и говорящим (Запрет статики)

Статичный 3D-меш или картинка головы ведущего **строго запрещены** на всех экранах пилота (`S1–S8`). Реализация в Three.js обязана включать 4 слоя (`docs/14_dnd_2024_complete_world_objects_skills_environments_and_live_gm_face.md`):
1. **Слой эмоций (применяется первым):** 16 ARKit blendshapes (брови, глаза, щёки) по тегу `[emotion: ...]`.
2. **Слой Real-Time Lip-Sync (поверх эмоций, `< 50 мс`):** Web Audio `AnalyserNode` (`fftSize = 256`) -> плавный `lerp` весов `jawOpen`, `mouthFunnel`, `mouthPucker`, `mouthSmileLeft/Right`, `mouthStretch` на `60 FPS`.
3. **Автономная жизнь и общение:** моргание каждые `2.8–5.5 сек`, дыхание (`0.22 Гц`), наклон и кивки в фазе `Listening` (когда говорит игрок), взгляд вверх-вбок в `Thinking`, и `lookAt`-слежение глазами за падающим 3D-кубиком `d20`.
4. **Anti-Static CI Gate:** если `morphTargetInfluences` не меняется `> 1.5 сек` — автотест клиента падает (`FAIL`).
