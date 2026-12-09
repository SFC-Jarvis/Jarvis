# Gemini の API キーを作って貼る

5 分ほど・無料です（Google のアカウントが要ります）。画像の**赤い枠**が押す場所です。

## 1. AI Studio を開く
[Google AI Studio](https://aistudio.google.com) を開き、**Get started** を押して Google のアカウントでログインする

![AI Studio の最初の画面と、Get started のボタン](images/00-get-started.png)

初めてのときは「Google AI Studio へようこそ」が出る。**18 歳以上**の欄にチェックを入れて **続行**（メールの受け取りの欄はチェックしなくてよい）

![Google AI Studio へようこその画面と、利用規約の同意](images/01-open-ai-studio.png)

## 2. キーを作る
最初は「Build your ideas with Gemini」の画面が開く。左のメニューの **Dashboard** を押す

![Build your ideas with Gemini の画面と、左のメニューの Dashboard](images/02-open-dashboard.png)

ダッシュボードが開いたら、左のメニューの **API キー** → 右上の **API キーを作成**（英語の画面では Get API key → Create API key。プロジェクトは新しく作る。名前は何でもよい）

![API キーの一覧と、右上の API キーを作成のボタン](images/03-create-key.png)

## 3. コピーする
一覧に出たキーを押して詳細を開き、**鍵をコピー** を押す（`AQ.` などで始まる長い英数字）

![API キーの詳細と、鍵をコピーのボタン（キーとプロジェクトは塗りつぶしてある）](images/04-copy-key.png)

## 4. JARVIS に貼る
下の欄に貼り、無料枠の扱いを確かめて **保存してはじめる**

> キーはパスワードと同じです。人に見せない・チャットや SNS に貼らない・スクリーンショットに写さない

## 無料枠の扱い
無料枠では、送った会話と返事が Google の製品改善に使われ、人が読むこともあります。秘密の話は Ollama（PC の中の AI）に切り替えて話してください。課金を有効にしたプロジェクトでは、改善に使われません（[Gemini API の規約](https://ai.google.dev/gemini-api/terms)）。

## うまくいかないとき
- **「Google がこのキーを受け付けませんでした」**: コピーの範囲が欠けていないか確かめ、だめならキーを作り直す
- **「上限」の表示が出る**: 無料枠は 1 分あたりの回数に上限があります。少し待ってから話しかける
- **キーを作り直したとき**: 新しいキーを貼り直すだけで替わります（JARVIS を止める必要はありません）
- 1 つのアカウントでキーを何本作っても、上限は増えません。上限を増やすためにプロジェクトを分けないでください（Google の規約に触れる恐れがあります）
