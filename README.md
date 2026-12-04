# 永不言弃 · 镜世界

一个以音乐节拍驱动的 Web 3D 跳跃游戏。小墨点自动逐拍前进，在落地时轻触屏幕、点击鼠标左键、按空格或 ↑，即可越过尖刺、断层或跳上高台。主菜单可选择 64 拍的《镜面脉冲》或 80 拍的《折光夜行》。后者用切分琶音串起连续高台，速度从 144 BPM 升至 168 BPM。两首曲目均在本地合成。

菜单显示所选谱面的最佳进度和最高连击，两项纪录分别取最高值。暂停、结算和离开页面时，正式游玩的成绩写入当前站点的本地存储。录像和编辑器试玩仅用于练习与复核。直接打开 `?level=demo-02` 可进入第二关的菜单。

## 本地开发和生产预览

使用 Node.js 24 和 pnpm 12.23.0。在仓库根目录运行：

```sh
pnpm install --frozen-lockfile
pnpm run dev
```

开发页默认在 `http://localhost:5173/`。构建并在局域网提供生产版本：

```sh
pnpm run build
pnpm run preview --host 0.0.0.0 --port 4173 --strictPort
```

在同一 Wi-Fi 的手机浏览器打开终端列出的 `Network` 地址，例如 `http://192.168.1.20:4173/`。浏览器在 HTTPS 和 localhost 上可尝试 WebGPU，普通局域网 HTTP 使用设备支持的 WebGL2。点击「开始挑战」解锁声音。四拍预备鼓结束，GO 表示开始自动前进。示例曲先自动跳四下，再在第 4 拍金环收拢时起跳，越过第 5 拍的尖刺。平地点击跨两格，紧邻的一级高台每拍按一次。45 ms 内获 PERFECT，45–90 ms 获 GOOD，另显示 EARLY 或 LATE 指出方向。超窗按键显示方向和 MISS，碰撞显示 MISS。

弹簧落台会压缩回弹，踩点跨格会在空中获得第二次弹射及额外 1 连击。穿门时切换表里世界，飞越门所在的地块也可触发。《镜面脉冲》在第 22 拍进入带玫红镜格的里世界，第 44 拍返回表世界。《折光夜行》的四扇门依次进出两轮。换边前两拍屏幕边缘亮起，镜头经轨道后方时有一拍可自动通过。启用减少动态效果后会保留固定机位和镜面换色。暂停键或 Esc 可暂停，结算后可重开或换关。

部署时把 `dist/` 的内容作为静态站点发布，保留 `assets/`、`charts/`、`models/` 和自带的解码器。WebGPU 发布站点使用 HTTPS。Vite 的 `preview` 用于本地验收。

## 设置与音频校准

在主菜单或暂停菜单打开「设置」。

1. 戴上准备使用的耳机或打开扬声器，点击「开始校准」。听到 120 BPM 的鼓点时连续点击圆盘 8 次，也可按空格。一次鼓点只采一笔，漏拍后重新计数。
2. 程序按中位数和中位绝对偏差剔除离群值，对保留的样本求平均。少于 5 个稳定样本时会提示重测。结果包含输出设备、输入设备及个人跟拍的综合偏差。
3. 「手动补偿」支持 −200 至 +200 ms。正值补偿偏晚输入。修改立即写入游戏音频时钟，并按当前站点保存在 `localStorage`。换耳机或扬声器后可重新校准。
4. 「镜面反射」提供自动、平面反射和对称倒影。自动档在桌面 WebGPU 上使用平面反射，触屏粗指针设备和 WebGL2 使用对称倒影。设置面板会显示实际采用的后端与档位，切换后可继续原来的暂停局。

## 录像与确定性调试

每局自动记录实际进入模拟的跳跃输入。死亡或通关后点击「回放本局」直接观看，也可「导出录像」。主菜单、暂停菜单和结算页的「导入录像」可以读取同一版谱面的 JSON。回放期间可暂停和继续，跳跃由录像驱动。再次点击「回放本局」可从录像起点重新核对。

```json
{
  "chartId": "demo-01-r3",
  "seed": 713,
  "offsetMs": 35,
  "inputs": [{ "beatTime": 3.93, "action": "JUMP" }, { "beatTime": 7.01, "action": "JUMP" }]
}
```

`beatTime` 是包含子帧精度的拍数，保留提早或延后的实际位置。浏览器延迟投递输入时，`appliedBeat` 另外保存实际衔接动作的拍数，以便在不同帧率下重现同一条跳跃轨迹。回放自动使用文件中的补偿和种子，个人设置仍供下一局使用。打谱器从选中拍试玩时，首个 `START` 动作保存该起点。复现需要相同 ID、地形和变速表，录像与谱面可一起归档。新版示例的 ID 为 `demo-01-r3`，旧示例录像需配套旧版游戏与谱面播放。

开发模式或生产 URL 加 `?stats=1` 后，可在控制台检查本局：

```js
mirrorReplay.snapshot()           // 状态、终止拍、连击和三档判定计数
mirrorReplay.export()             // 当前录像
mirrorReplay.onJudgment = (beat, grade, combo) => console.log(beat, grade, combo)
mirrorPerf.report()               // FPS、P99、主循环耗时、Draw Calls 与实际后端
mirrorBudget()                    // 皮肤三角面与含倒影的场景面数上界
```

帧统计只采集游玩阶段，重开清零，P99 取最近 16,384 个帧间隔。可用 `/?backend=webgl2&stats=1` 检查 WebGL2，或用 `/?reflection=symmetry&stats=1` 在 WebGPU 上检查对称倒影。性能时间线中的 `mirror-menu-ready` 标记可操作菜单，`mirror-track-ready` 标记 3D 渲染管线准备完成。

## 打谱工作室

从主菜单进入，或打开 `/?mode=editor`。工作室独立加载，默认提供可修改的示例谱面。

- 点击「新建」，填写曲名、BPM、首拍偏移、难度和地块数。可载入本地 OGG、MP3、WAV，或使用内置合成节拍器。
- 点击或拖动波形定位，滚轮或底部滑杆平移，按住 Ctrl 滚动缩放。试听支持 0.5×、0.75× 和 1×。
- 点击地形、演出或变速轨，在右侧编辑选中拍。录制时数字 1–5 分别写入平台、尖刺、断层、弹簧、传送门。Q / W / E / R 分别写入镜面翻转、镜头角度、色彩主题、涟漪。录入位置按音频时间吸附到最近的拍点。
- 「从头试玩」与「从选中拍试玩」均进入正式 3D 场景。「返回编辑」保留草稿、音频和选区。
- 导入、导出都经过 Zod 校验。JSON 保存音源路径，使用自选音乐时请一并保存原文件。重新打开可再次载入同名音频，部署时可放在 `public/audio/` 中与 `meta.audioUrl` 对应的位置。

演出参数包括 `mirror_flip.params.angleDeg`、`camera_angle.params.angleDeg`（±20°）、`color_theme.params.theme`（`glacier` / `amethyst`）和 `ripple_pulse.params.strength`（0–2）。过渡长度取 `durationBeats`。

## 引擎、资产和验证

TypeScript 严格模式与 Zod 维护数据契约。纯 TS 的 `src/core/` 管理时钟、解析运动、碰撞与录像。Web Audio 提供硬件时钟，Babylon.js 9 负责实例化轨道、镜面反射、Bloom 和粒子。校准和录像均通过同一音频时钟工作，画面刷新率独立于判定。

主菜单与暂停菜单可切换程序化小墨点和棱镜王冠。运行 `pnpm run model:crown` 可重新生成含 Draco 网格与 BasisU KTX2 贴图的 `public/models/facet-crown.glb`。加载时检查单皮肤 5,000 三角面、桌面场景 150,000 三角面与移动场景 60,000 三角面预算。

```sh
pnpm run typecheck
pnpm run lint
pnpm test
pnpm run build
pnpm run test:coverage
```

GitHub Actions 在 push 和 pull request 时执行冻结锁文件安装、类型检查、架构检查、测试和生产构建，检查核心覆盖率门槛并归档静态产物。macOS 作业用原生 Safari 打开同一份产物，实际开始游戏，导入含三档判定的录像并复播两次，逐条比对拍数、判定和连击。

工程约束和里程碑见[完整规范](docs/SPEC.md)。仓库的[研发提示词](AGENT_PROMPT.md)保留了各阶段的任务说明。
