# 《永不言弃：镜世界》Web 版 — 完整软件工程与研发规范 (SPEC v1.0)

> **文档定位**：本文档为《永不言弃：镜世界》（*Give It Up! Mirror World*）Web 复刻版项目的唯一权威工程规范（Single Source of Truth）。所有架构设计、代码实现、美术资产、UI/UX 交互与测试验收均须严格遵循本文档。

---

## 1. 项目概述与核心目标

本项目旨在使用现代 Web 图形与音频技术，1:1 复刻经典节奏跳跃游戏《永不言弃：镜世界》的核心玩法与视听体验：
- **核心玩法**：音乐节拍驱动的自动前进与踩点大跳、尖刺/断层/高台障碍躲避、零延迟重开（Zero-Latency Restart）。
- **核心特色**：立体弧形/纵深轨道、实时平面镜面倒影、节奏触发的“镜世界”视角翻转与空间涟漪特效。
- **工程目标**：桌面端稳定 120/144 FPS，移动端稳定 60 FPS，音画同步累积漂移 **0ms**，热路径 **Zero-GC（零垃圾回收抖动）**。

---

## 2. 技术栈选型与版本锁定

| 模块 | 选型方案 | 选型理由与工程要求 |
| :--- | :--- | :--- |
| **编程语言** | **TypeScript 5.x** (`strict: true`) | 强类型约束谱面 Schema、核心状态机与着色器 Uniform 接口。 |
| **3D 渲染引擎** | **Babylon.js 9.x**（WebGPU 优先，自动降级 WebGL2） | 工业级 Web 引擎；原生支持 WGSL 着色器、Frame Graph 渲染管线、GPU 实例化（Thin Instances）与 GPU 粒子系统。**禁止引入 Three.js**。 |
| **音频与时钟** | **原生 Web Audio API** | 严禁使用 `<audio>` 标签或 `setInterval` 驱动节奏；必须以 `AudioContext.currentTime` + `getOutputTimestamp()` 为唯一时钟基准。 |
| **UI 框架** | **原生 DOM / Preact / SolidJS**（轻量级） | HUD 独立覆盖于 Canvas 之上，禁止在游戏主循环中触发重型虚拟 DOM Diff。 |
| **数据校验** | **Zod** | 对谱面 JSON、本地存档、回放录像进行运行时强类型校验。 |
| **构建与工程** | **Vite 6.x + Vitest + ESLint + Prettier** | 极速冷启动、Tree-Shaking、核心逻辑自动化单元测试与架构边界静态检查。 |

---

## 3. 系统架构与代码框架

### 3.1 四层绝对隔离架构
音游开发的第一铁律是**“表现层与逻辑层绝对隔离”**。即便完全移除 3D 渲染引擎，核心逻辑也必须在纯 Node.js（Vitest）环境中 100% 确定性运行。

```text
┌─────────────────────────────────────────────────────────────┐
│  UI 交互层 (src/ui)         : 订阅事件总线，渲染 HUD/菜单/校准   │
├─────────────────────────────────────────────────────────────┤
│  渲染表现层 (src/render)     : Babylon.js 9 (WebGPU/WGSL)     │
│                             : 只读 Core 状态快照，严禁修改逻辑   │
├─────────────────────────────────────────────────────────────┤
│  核心模拟层 (src/core)       : 纯 TS，零引擎依赖                │
│                             : FSM / 解析运动学 / 判定 / 回放    │
├─────────────────────────────────────────────────────────────┤
│  音频时钟层 (src/audio)      : AudioContext 硬件时钟 & 音频池   │
└─────────────────────────────────────────────────────────────┘
```

### 3.2 标准目录结构
```text
mirror-world-web/
├── docs/
│   └── SPEC.md                  # 本工程规范文档
├── public/
│   ├── audio/                   # 预解码音频资产 (.ogg / .mp3)
│   ├── charts/                  # 谱面 JSON 文件 (遵循 ChartSchemaV1)
│   └── models/                  # 外部压缩模型 (.glb + Draco) 与贴图 (.ktx2)
├── src/
│   ├── core/                    # [红线：禁止 import @babylonjs/* 或 DOM]
│   │   ├── clock/               # AudioClock 高精度时钟与 BPM 换算
│   │   ├── fsm/                 # 游戏状态机 (Boot/Menu/Playing/Paused/Dead/Clear)
│   │   ├── physics/             # 基于节拍的解析运动学 (禁止使用物理引擎)
│   │   ├── judge/               # 判定窗口与输入缓冲队列 (Input Buffer)
│   │   └── replay/              # 确定性录像录制与回放
│   ├── schema/                  # Zod 强类型定义 (ChartSchemaV1, Config, Replay)
│   ├── audio/                   # Web Audio API 解码缓存池与混音器
│   ├── render/                  # [渲染层 - Babylon.js 9 WebGPU]
│   │   ├── EngineBootstrap.ts   # WebGPU 优先初始化与 WebGL2 降级
│   │   ├── pipeline/            # Frame Graph、平面反射、Bloom 后处理
│   │   ├── shaders/             # WGSL 着色器 (镜面涟漪、果冻形变、空间扭曲)
│   │   ├── entities/            # 小墨点、Thin Instances 轨道池、GPU 粒子
│   │   └── camera/              # 轨道跟随、镜像翻转运镜、屏幕震动
│   ├── editor/                  # 内置可视化打谱器 (按需路由加载)
│   ├── ui/                      # HUD、主菜单、结算页、音频延迟校准向导
│   └── main.ts                  # 依赖注入与启动入口
└── tests/                       # Vitest 单元测试 (覆盖 src/core >= 90%)
```

---

## 4. 核心子系统工程规范

### 4.1 音频与高精度时钟子系统 (`core/clock` & `audio/`)
1. **唯一时间公式**：
   $$t_{	ext{song}} = (	ext{ctx.currentTime} - t_{	ext{start}}) 	imes 	ext{playbackRate} - 	ext{userOffsetSec}$$
   结合 `ctx.getOutputTimestamp()` 补偿系统音频缓冲区输出延迟。
2. **子帧输入时间戳（Sub-frame Input Timing）**：
   - 在 `pointerdown` / `keydown` 原始事件触发瞬间，立即记录 `event.timeStamp` 并映射至 `AudioContext` 时间轴，压入定长环形缓冲区（Ring Buffer），供主循环精确判定，消除 60Hz 帧率带来的 16.67ms 采样抖动。
3. **音频解锁与内存预解码**：
   - 必须在首次用户交互回调中执行 `audioContext.resume()`。
   - BGM 与 SFX（点击、落地、完美、碎裂）必须通过 `decodeAudioData` 完整预解码为 `AudioBuffer` 驻留内存，确保死亡重开时 **0ms Seek 延迟**。

### 4.2 确定性解析运动学与判定子系统 (`core/physics` & `core/judge`)
1. **严禁使用通用物理引擎（如 Havok / Cannon / Rapier）**：数值积分的浮点误差会导致音画漂移。
2. **解析运动学方程**：小墨点坐标必须为当前节拍数 $B$ 的纯函数：
   - 水平位置为 `x = B × TILE_SPACING`，一拍前进一格。
   - 取实际起跳拍到落点拍的归一化进度 `t = (B − 起跳拍) / (落点拍 − 起跳拍)`。等高正拍起跳的脚底高度为 `y = 台面高度 + 4H × t × (1 − t)`，其中 H 是本次起跳的峰高。
   - 平地小跳用一拍，脚底离起跳面最高 1.05。踩点时优先跳上相邻的一级高台，一拍登顶，最高 1.70。若下一格等高或更低，固定用两拍落到第二格，最高 2.30。跨格同时检查中途尖刺和落点。
   - 连续高台需要每级单独踩点。弹簧被动小跳峰高为 1.22。踩点跨格时，两段相接的抛物线提供第二次向上冲量，峰高 2.85，可登上高两级的平台并额外奖励 1 连击。升台弧线通过起跳脚底、上述峰高及目标台面，拍后输入从当前姿态衔接。
3. **判定窗口规范**：
   - `PERFECT`：$\Delta t \in [-45	ext{ms}, +45	ext{ms}]$
   - `GOOD`：$\Delta t \in [-90	ext{ms}, +90	ext{ms}]$
   - `MISS / EARLY`：超出 $\pm 90	ext{ms}$ 或触发障碍碰撞。
   - HUD 在 GOOD 和超窗输入旁保留 EARLY / LATE，碰撞显示 MISS。录像计分仍使用 PERFECT、GOOD、MISS 三档。
4. **输入缓冲（Input Buffer）**：允许玩家在落地前的完整 GOOD 窗口（含 `90ms` 边界）提前按键，系统缓存该指令并在下一拍起跳点触发。拍后有效输入从已经呈现的高度接入大跳，按原计划落拍。开局与重开均播放四拍预备鼓，画面同步显示 4、3、2、1，首拍显示 GO。示例曲开场有四次安全小跳，金色外环收拢至内圈时起跳。暂停后继续剩余拍数。

### 4.3 渲染与“镜世界”特效子系统 (`render/`)
1. **WebGPU 优先与降级**：检测 `navigator.gpu`，优先创建 `WebGPUEngine`，失败时无缝降级至 `Engine (WebGL2)`。
2. **镜世界视觉实现**：
   - **高配模式**：通过 Babylon.js Frame Graph 配置独立 Planar Reflection Pass，在镜面地面 WGSL 着色器中结合法线与水波纹算法采样倒影。
   - **低配降级**：自动切换为对称矩阵复制渲染（无额外 RenderTarget 开销）。
   - **镜像翻转（Mirror Flip）**：**严禁修改 Core 逻辑坐标**。翻转必须完全在渲染层通过摄像机 View/Projection 矩阵插值或轨道根节点旋转完成。
3. **极致合批与 GPU 粒子**：
   - 所有轨道平台、柱体、尖刺强制使用 `Mesh.thinInstanceSetBuffer`（GPU 实例化）渲染。
   - 落地墨滴溅射与死亡爆裂强制使用 `GPUParticleSystem`。

### 4.4 数据驱动谱面规范 (`schema/chart.schema.ts`)
所有关卡必须为符合 `ChartSchemaV1` 的 JSON 文件，支持：
- `meta`：曲目 ID、标题、音频路径、初始 BPM、首拍偏移 `offsetMs`、难度星级。
- `timingPoints`：支持曲目中途变速（BPM 变化表）。
- `tiles`：每拍的地形类型（`normal` / `spike` / `gap` / `spring` / `portal` / `pulse_spike` / `elevator` / `fragile`）与高度层级 `elevation`。
- `events`：镜世界演出事件轨（`mirror_flip` / `camera_angle` / `color_theme` / `ripple_pulse`）。

传送门以地块中心拍为穿越平面。每次落地或飞越该平面时切换一次表里世界，触发穿门音效、光带与镜面涟漪。世界状态保持到下一扇门，暂停、回放和从选中拍开始试玩均沿用对应拍点的状态。镜头换边正中的一拍应能自动通过。

### 4.5 确定性录像与回放 (`core/replay`)
标准模式保留金环与 ±45/90ms 窗口，硬核模式隐藏金环并使用 ±35/70ms。模式在开局时锁定，缺少模式字段的旧录像按标准模式播放。

每次游玩仅记录 `{ chartId, seed, offsetMs, mode, inputs: Array<{ beatTime, action }> }`，支持导入 JSON 100% 复现任意一局的判定与死亡现场，用于自动化回归测试与 Bug 排查。

---

## 5. 3D 建模能力与美术资产验收标准

### 5.1 建模路线（程序化为主 + 外部资产为辅）
- **程序化建模（80%~90% 主力，资产体积 0KB）**：
  - 小墨点本体：高细分球体 + WGSL 顶点着色器实现挤压拉伸（Squash & Stretch）果冻形变 + 独立眼睛网格。
  - 轨道/平台/尖刺/传送门：使用 `MeshBuilder` 生成圆柱、倒角立方体、圆锥、圆环，配合 Thin Instances 批量实例化。
  - 镜面地面：程序化平面网格 + 自定义 WGSL 反射与波纹着色器。
- **外部 Blender 建模（10%~20% 进阶装饰与皮肤）**：
  - 适用范围：复杂角色皮肤（王冠、耳机、机甲）、背景浮空雕像/建筑。
  - 导出规范：统一导出 **glTF 2.0 (`.glb`)**，强制经过 `gltf-transform` 执行 **Draco 几何压缩**，贴图强制转换为 **KTX2 (BasisU)** 格式。

### 5.2 建模与视觉验收标准
1. **面数预算**：单个复杂角色皮肤三角面 $\le 5,000$；单屏同屏可见总三角面（含倒影）桌面端 $\le 150	ext{k}$，移动端 $\le 60	ext{k}$。
2. **材质与光影**：PBR 材质金属度/粗糙度符合镜面冷峻质感；踩点平台边缘须有清晰自发光（Emissive）配合 Bloom 泛光；障碍物（红色尖刺）与背景色对比度 $\ge 4.5:1$，确保高速移动下 100% 可辨识。
3. **动态反馈**：小墨点起跳拉长、落地压扁的形变曲线必须与节拍相位严格同步，不得出现穿模（穿透地面或平台）。

---

## 6. UI/UX 设计与交互验收标准

1. **零遮挡 HUD**：游戏进行中仅显示顶部极简进度条、百分比/连击数、右上角暂停键；不得出现遮挡轨道视线中央区域的弹窗或文字。
2. **0 延迟重开（虐心游戏核心体验）**：角色死亡后，提供“点击任意位置 / 按空格键”在 **$\le 150	ext{ms}$** 内瞬间复位轨道、清空粒子并从第 0 拍重新播放音频。
3. **音频延迟校准向导**：设置页必须内置可视化延迟校准工具（循环播放 120 BPM 节拍器，玩家连续点击 8 次自动计算平均延迟 `offsetMs`，并支持 `-200ms ~ +200ms` 手动微调）。
4. **全平台输入与适配**：
   - 桌面端支持 `Space` / `Up` / `鼠标左键`；移动端支持全屏单指触摸（禁用浏览器双击缩放、长按选中与下拉刷新 `touch-action: none`）。
   - 横屏与竖屏自适应：宽高比变化时设定透视 FOV 与距离，游玩中锁定镜距，只跟随水平进度并阻尼跟随台面。翻转前两拍亮起屏幕边缘提示，机位以世界竖直方向为上，经轨道后方水平换边。横竖屏均需看清前方 **4~6 拍** 地形。

---

## 7. 编码红线与性能工程指标

### 7.1 编码红线（严禁违反）
1. **架构隔离红线**：`src/core/**` 严禁 `import` 任何 `@babylonjs/*`、`window`、`document` 或浏览器 DOM API（通过 ESLint 强制拦截）。
2. **热路径零分配红线（Zero-GC Hot Path）**：在每帧执行的 `update()` / `render()` 中，**绝对禁止** `new Vector3()`、`new Object()`、数组解构 `[...arr]`、`Array.map/filter` 及临时字符串拼接。必须预分配复用对象与使用对象池（Object Pool）。
3. **禁止硬编码关卡**：所有地形、BPM、镜面翻转演出必须由 `ChartSchemaV1` JSON 驱动。

### 7.2 性能工程基线 (Performance Budgets)
| 指标项 | 桌面端目标 | 移动端目标 | 验证工具 |
| :--- | :--- | :--- | :--- |
| **帧率 (FPS)** | 稳定 120 / 144 FPS | 稳定 60 FPS | Babylon FPS / $P_{99}$ 帧时间 $< 16.6	ext{ms}$ |
| **主线程单帧 JS 耗时** | $< 2.5	ext{ms}$ | $< 5.0	ext{ms}$ | Chrome DevTools Performance |
| **Draw Calls** | $< 40$ | $< 25$ | Babylon Inspector |
| **首屏资源体积 (Gzip)** | $< 5	ext{MB}$ | $< 5	ext{MB}$ | Vite Bundle Analyzer |
| **Core 单元测试覆盖率** | $\ge 90\%$ | $\ge 90\%$ | Vitest Coverage |

---

## 8. 研发里程碑、阶段目标与验收标准 (SDLC)

| 里程碑 | 阶段名称 | 核心开发目标 | 验收标准 (Definition of Done) |
| :--- | :--- | :--- | :--- |
| **M1** | **引擎底座与时钟验证** | 搭建 Vite+TS+Babylon.js 9 (WebGPU/WebGL2)；实现 `AudioClock`、子帧输入采集与 `AudioManager`；编写核心层单测。 | 连续运行 5 分钟 120 BPM 节拍器，视觉闪烁与音频累积漂移 **0ms**；`pnpm test` 全部通过；ESLint 0 报错。 |
| **M2** | **无美术灰盒闭环** | 实现 `ChartSchemaV1` 解析、解析运动学、判定窗口、输入缓冲、障碍碰撞、0 延迟重开与基础 HUD。 | 仅用基础几何体可完整通关 `demo-01.json` 曲目；死亡重开延迟 $< 150	ext{ms}$；热路径无 GC 峰值。 |
| **M3** | **镜世界视觉与特效** | 接入 Thin Instances 轨道池、Frame Graph 实时镜面反射、WGSL 水波纹/果冻形变、镜像翻转运镜、Bloom 与 GPU 粒子。 | 视觉达到《镜世界》冷峻镜面质感；全特效开启下 Draw Calls $< 40$，移动端稳定 60 FPS，无穿模。 |
| **M4** | **打谱器与资产管线** | 开发内置可视化打谱器（波形图、节拍吸附、实时试玩、JSON 导出）；接入外部 `.glb` (Draco) 与 `.ktx2` 加载规范。 | 无需手写 JSON，30 分钟内可完成一首新曲谱面编排并导出运行；外部皮肤模型加载正常且符合面数预算。 |
| **M5** | **调优、回放与发布** | 完成音频延迟校准向导、确定性回放系统、多浏览器（Chrome/Safari/Edge）WebGPU/WebGL2 兼容验收与生产构建。 | 全平台兼容无报错；回放系统 100% 复现输入；首屏加载 $< 3	ext{s}$；通过全部性能基线检查。 |
