# ポケットCAD

iPad・スマホのブラウザーで使える、履歴ベースの3D CADです。スケッチ（平歯車を含む）、押し出し、回転、穴、丸み、面取り、パターン、ミラー、STL書き出しに対応しています。iOS 12 以降の Safari での動作を目標にしています。

**使う:** https://helloeveryonekusoo.github.io/pocket-cad/

モデルは端末のブラウザーの中だけに保存されます。大事なものは JSON でも書き出してください。

## 中身

- `index.html` と `sw.js`: 公開されるアプリ本体。`build.js` が作るので、直接は編集しません
- `src/`: 元のソース（`js/kernel.js` が形状エンジン、`js/sketch.js` がスケッチ、`js/app.js` が画面）
- 組み立て: `npm install && npm run build`

使用ライブラリ: [three.js](https://threejs.org/)（MIT）、[Manifold](https://github.com/elalish/manifold)（Apache-2.0）
