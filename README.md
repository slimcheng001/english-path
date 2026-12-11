# English Path — 个人英语训练平台

English Path 是一套长期、可迁移、可独立运行的个人英语学习系统。课程内容和生产规则保存在本仓库，AI 是可替换的辅助工具。

## 项目文档

- [课程总纲](curriculum/课程总纲.md)
- [阶段一第 1 周课程包（v1.1 学习者试学版）](curriculum/阶段一第1周-正式课程包.md)
- [阶段一第 2 周课程包（v0.1 待审核草稿）](curriculum/阶段一第2周-待审核课程包.md)
- [阶段一第 1 周学习记录表](curriculum/阶段一第1周-学习记录表.md)
- [第一周质量复核记录](curriculum/reviews/EP-S1-W01-质量复核记录.md)
- [课程生产手册](curriculum/system/01-课程生产手册.md)
- [标准课程模板](curriculum/system/02-标准课程模板.md)
- [学习者能力档案](curriculum/system/03-学习者能力档案.md)
- [长期路线图与课程目录](curriculum/system/04-长期路线图与课程目录.md)
- [第 1—12 周执行路线图](curriculum/system/04-长期路线图与课程目录.md)
- [课程制作与上线进度总表](curriculum/system/05-课程进度总表.md)
- [课程质量检查清单](curriculum/system/06-质量检查清单.md)
- [AI 接续提示词](curriculum/system/07-AI接续提示词.md)
- [跨模型接续与 DeepSeek Harness 开发手册](docs/AI接续与DeepSeek-Harness开发手册.md)
- [仓库级 AI 编程代理规则（AGENTS.md）](AGENTS.md)
- [DeepSeek 下一周课程生成提示词](curriculum/system/08-DeepSeek下一周课程生成提示词.md)

## 当前网站功能

- 响应式界面：适配手机与电脑
- 学习首页：每日学习路径与学习概览
- 第一周课程模块：仓库已有 Day 1—Day 7 逐日浏览与本地完成标记代码（线上状态待验证）
- 文章课堂：原创文章、词汇搭配、来源标注
- 语法课堂：五大基本句型第一课
- 练习中心：阅读理解与句型检测、解析和错题记录
- 词汇复习：掌握状态与简化间隔复习
- 学习档案：测验结果、错误记录
- JSON 学习档案导入/导出
- PWA manifest 与 Service Worker（HTTPS 部署后可安装）

## 当前限制与真实状态

1. 网站第一版不包含 AI 自动批改、云端账号、多设备同步或真实听力音频。
2. 学习数据目前保存在当前浏览器的 localStorage。清除浏览器数据前请先导出档案。
3. 手机和电脑之间不会自动同步；可通过 JSON 导出/导入迁移。
4. 仓库中已有第一周七天课程模块代码，支持逐日浏览与本地完成标记；GitHub Pages 线上显示仍需在用户端验证，其他周课程尚未接入。
5. 课程生产体系已建立初版；阶段一第 1 周课程包仍需逐课质量复核和网站接入。
6. 课程文件写入仓库不等于网站已上线该课程。具体状态以课程进度总表为准。
7. PWA 安装及离线缓存需要 HTTPS 或 localhost。

## 本地预览

解压项目后，在项目目录启动静态服务器，例如：

```bash
python -m http.server 8000
```

浏览器访问 `http://localhost:8000`。

## 后续建设原则

- 先完成课程内容和质量审核，再接入网站。
- 核心静态课程不依赖 AI 服务也能学习。
- AI 模型通过服务端统一接口替换；API Key 只保存在服务端环境变量或密钥管理服务，绝不写入 Git 仓库或前端代码。
- 任何新功能只有完成开发和测试后，才标记为已上线。


## 词汇去重与跨模型接续

- [全局核心词汇总表](curriculum/vocabulary/核心词汇总表.md)：登记已正式教学的核心新词，供每周全历史去重。
- [DeepSeek 下一周课程生成提示词](curriculum/system/08-DeepSeek下一周课程生成提示词.md)：供其他 AI 接续生产下一周课程。
- 课程生产手册新增“核心词汇全局去重与递进规则”。每周核心新词必须查重；旧词可以复现，但不得重复计为新核心词。


## API 接入与服务器维护

- [AI 自动生成课程与网页发布设计](docs/AI课程自动生成与网页发布设计.md)
- [跨模型接续与 DeepSeek Harness 开发手册](docs/AI接续与DeepSeek-Harness开发手册.md)：明确未来由 DeepSeek/可替换模型读取学习数据、生成下一周课程、网页预览审核并直接发布；当前为目标设计，后端尚未部署。

- [DeepSeek API 接入与服务器安全维护手册](docs/DeepSeek_API接入与服务器安全维护手册.md)：包含官方 API 地址、English Path 后端接口约定、Node.js 示例、阿里云安全组、密钥保护、备份与维护清单。注意：这是配置指南，不代表后端已经部署。
- [DeepSeek 下一周课程生成提示词](curriculum/system/08-DeepSeek下一周课程生成提示词.md)：根据历史课程和全局词汇表生成下一周课程。
