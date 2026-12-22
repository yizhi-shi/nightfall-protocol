# 夜幕协议 II v2.0.0 — 测试报告

测试日期：2026-12-22（Asia/Shanghai）  
测试对象：`nightfall-protocol-repo/index.html`（由 `npm run build` 生成）  
浏览器：Chrome（`/opt/google/chrome/chrome`，Playwright-core 1.66.1，非 headless，X display `:101`）  
Node：`v24.21.0`  
构建产物：`built index.html — 816.1 KiB, js 762.6 KiB`

> 说明：为在无硬件加速的环境里稳定验收，功能回归使用 `?quality=low&test=1`；视觉截图使用 `?quality=high`。两者都是实际浏览器运行，不是单元测试替身。

## 1. 如何复现

```bash
npm install
npm run build
npm test                    # smoke + baseline + mechanics
npm run test:shots          # 1440x900 高画质截图
npm run test:zip            # 解压 release ZIP 后离线启动
```

根据机器调整：

```bash
CHROME_PATH=/path/to/chrome DISPLAY=:0 npm test
```

## 2. 自动化结果

### 2.1 全量回归

```text
SMOKE PASS {"menu":{"levels":6,"ruleTitle":"排压序列"},"started":{"state":"playing","difficulty":"困难","badge":"困难","mechanic":"scan","roles":["grunt","skirmisher","marksman","elite"],"pulse":0,"light":true,"pointerLock":true},"afterKeys":{"scans":true,"cooldown":11.837500000000002,"shots":1,"mag":28,"light":true,"errors":0},"errors":0}

BASELINE PASS {"bodyBlockDistance":0.8949999999999996,"fenceZ":-0.5199996273310216,"yawDelta":-1.4025000000000003,"pitch":0.22999999999999998,"shots":3,"state":"playing","errors":0}

MECHANICS PASS {"l1":{"pressure":"pass","wrongDamage":8.159999999999997,"win":"撤离完成"},"l2":{"scanGate":"pass","win":"pass"},"l3":{"phaseLocks":"pass","missReset":"pass","win":"pass"},"l4":{"thermalWindow":"pass","overheatDamage":"pass","win":"pass"},"l5":{"uplinkHoldout":"pass","reinforces":"pass","win":"pass"},"l6":{"shield":"pass","pulseBreak":"pass","phases":"pass","wins":"pass"}}
```

验收包含：

- 菜单 6 关、键盘 `[`/`]` 切关、数字键 3 切困难、`Enter` 开始。
- 真实鼠标开火、真实键盘 `F` 开火、`Q` 开镜、`G` 脉冲、`T` 枪灯、`E` 相位启动/锁定。
- 节省时间的调试接口只用于传送、直接完成节点、切换难度和加速长流程；机制判定本身走游戏正式代码。
- 六关都完成了“机制 → 解锁 → 传送到撤离平台 → 胜利结算”的完整闭环。
- 每个页面都断言无 console error、无 pageerror、无外部网络请求。
- 基线回归测量了：玩家与敌人实体阻挡、铁丝网碰撞、方向键转身/抬头、枪模贴墙下沉、开镜、开火、装弹、暂停/继续。

### 2.2 六关机制拆分

| 关卡 | 验证内容 | 结果 |
| --- | --- | --- |
| 01 | 先关 A 被拒绝并造成护甲/生命伤害；按 `B → C → A` 后闸门打开、进入胜利 | 通过 |
| 02 | 无扫描窗口时完成信标被拒绝；`G` 后扫描窗口内可完成；三节点后开闸 | 通过 |
| 03 | 真实 `E` 启动；故意错区扣血并重置本座；两次正确锁定完成一座；三座完成 | 通过 |
| 04 | 第一座阀门后 45 秒窗口启动并递减；超时后持续掉血；三座完成后泄压、开闸 | 通过 |
| 05 | 三控制台后闸门仍关闭；25 秒上行；约 10 秒后增援（突袭者/射手）；完成才开闸 | 通过 |
| 06 | Boss 带盾、普通子弹先打盾；`G` 破盾并眩晕；漏掉 8 秒窗口会重新架盾；66% / 33% 阶段重新架盾并刷增援；击倒后开闸 | 通过 |

### 2.3 截图脚本

```text
shot menu ok
shot combat ok
shot phase ok
shot boss ok
shot uplink ok
```

截图：`docs/screenshots-v2/`（1440×900，高画质；不隐藏游戏 HUD，只在截图冻结前移除一次性 toast）。

### 2.4 离线 ZIP

`npm run test:zip` 会：

1. 解压 `release/nightfall-protocol-v2.0.0.zip` 到临时目录；
2. 校验 ZIP 内 `index.html` 与当前构建的字节哈希一致；
3. 用 `file://` 打开 ZIP 内 `index.html`，进入菜单、开始游戏；
4. 断言没有外部网络请求、没有 console/page error。

结果：

```text
OFFLINE ZIP PASS {"zipPath":"/root/.dsh/state/superagent/nightfall-protocol-repo/release/nightfall-protocol-v2.0.0.zip","menu":{"title":"夜幕协议 II · 逆潮 — 07 号泵站","rule":"排压序列","levels":6},"state":"playing","errors":0}
```

ZIP 大小约 11 MB，包含 53 个文件：`index.html`、README、两版提示词、源码、测试、截图和本报告。

## 3. 对提示词验收矩阵的对应

- **单文件 / 离线 / 无外部素材**：`index.html` 内联 CSS、JS 和 Three.js；smoke 与 ZIP 测试检查了请求列表。
- **六关签名机制**：见第 2.2 节与实际 `src/levels.js`。
- **玩家工具箱**：`G` 脉冲、`T` 枪灯、鼠标 + 键盘双通路，真实键盘与鼠标路径都有验证。
- **敌人分工与 Boss**：六关至少 3 种角色；第 5 关 10 名敌人、第 6 关 Boss + 禁卫 + 2 个增援位；Boss 护盾与阶段已自动化验证。
- **HUD / 菜单规则卡**：`tests/mechanics-v2.mjs` 对每关的规则标题、规则正文和机制类型做了断言；截图脚本检查了实际渲染。
- **可读性**：`?quality=high` 截图确认暗部、枪灯、目标、Boss 护盾与 HUD 可读；见截图。
- **性能**：保留自动画质与软件渲染器检测；本机 llvmpipe 下验证的是功能正确性，不代表实体 GPU 的帧率。
- **章节结局**：六关都有独立结算；第 6 关结束后回到开始界面，并由 `setupEndUI` 显示「第二季完成 / 逆潮终章」。

## 4. 已知限制与测试边界

1. 相位同步测试为了消除帧率差异，会把游标位置对齐到绿色区后再发送真实 `E` 键；机制逻辑、伤害和重置仍走正式代码。真实玩家操作通过后续的 `E` 测试路径验证。
2. 传送和部分胜利加速使用了 `window.__NF` 调试接口（`?test=1` 或控制台）；这些接口不会出现在正常 UI 中，也不影响无调试时的流程。
3. 未做跨浏览器矩阵（只验证了 Chrome）；未做实体 GPU 的性能基准；未做长时间 soak test。
4. 旧版 `docs/LEVEL_DESIGN.md`、`docs/AUDIO_NARRATIVE.md` 是 v1.2 设计记录；v2.0 的机制与声音新增以 `README.md`、`PROMPT.md`、本报告和截图为准。
