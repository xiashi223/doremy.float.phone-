// 栖星「城邦推演」0 Token 本地叙事生成器：
// 仅作为主体的轻巧添头，全部展开文本保证 >= 300 字，支持融合用户勾选的世界书风味与角色自定像素物品。

import {
  CITY_DISTRICTS,
  getWeatherImpactDetail,
  type AlmanacSnapshot,
  type CityDistrictId,
  type CityMetrics,
} from "./stardwell-almanac";
import type {
  StardwellChoiceOption,
  StardwellChronicleRecord,
  StardwellPendingChoice,
  StardwellResidentRequest,
  StardwellWeatherCache,
} from "./stardwell-storage";
import { extractWorldBookFlavor, pickFlavorItems, type WorldBookFlavor } from "./stardwell-worldbook";

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function pick<T>(arr: ReadonlyArray<T>, seed: number): T {
  return arr[Math.abs(Math.floor(seed)) % arr.length] ?? arr[0];
}

function nowIso(): string {
  return new Date().toISOString();
}

export type NarrativeCtx = {
  characterId: string;
  planetName: string;
  stage: number;
  metrics: CityMetrics;
  almanac: AlmanacSnapshot;
  weather: StardwellWeatherCache;
  recentFavCount: number;
  customSpriteLabel?: string;
  worldBookIds?: string[];
  seed: number;
};

function buildWorldBookParagraph(flavor: WorldBookFlavor, seed: number): string {
  const picked = pickFlavorItems(flavor, seed);
  if (!picked.bookLabel) {
    return "若是日后想让这方城邦的奇闻更贴合你的故事世界观，随时可以在本弹窗右上角点开「世界书」勾选对应卷册；未勾选时，一切仍会保持轻盈纯粹的本地风味，绝不消耗任何 Token，也不会改动你的聊天记录。";
  }
  const termPart = picked.primaryTerm && picked.secondaryTerm && picked.secondaryTerm !== picked.primaryTerm
    ? `街角的木牌与手札里悄悄出现了「${picked.primaryTerm}」与「${picked.secondaryTerm}」的字样，引得过路人多停了半步`
    : picked.primaryTerm
    ? `居民不知从哪阵季风里听来了「${picked.primaryTerm}」的典故，顺手把它记进了本旬的茶余闲谈里`
    : "一缕从书页间溢出的旧日风物悄然渗入了街巷";
  const snippetPart = picked.snippet
    ? `抄写员在批注栏里工工整整地抄了一句——“${picked.snippet}”，合上册子时还忍不住对着窗外笑了笑。`
    : "风物与眼前的潮汐、灯火交叠在一起，让本就熟悉的街道添了几分陌生而迷人的层次。";
  return `此刻已装配世界书《${picked.bookLabel}》，${termPart}。${snippetPart}`;
}

function skyVisualLine(ctx: NarrativeCtx): string {
  if (ctx.customSpriteLabel) {
    return `抬头望去，悬于高空的「${ctx.customSpriteLabel}」像素剪影正被一层松软云团轻轻环绕`;
  }
  return `抬头望去，${ctx.planetName}的云带与星环正以一贯温柔的节奏在深空里缓缓流转`;
}

const DISTRICT_SCENES: Record<CityDistrictId, ReadonlyArray<{ title: string; lead: string; body: string; tail: string }>> = {
  market: [
    {
      title: "退潮后的蓝玻璃漂流瓶",
      lead: "清晨浅海刚刚退过半尺，市集最外侧的木栈道就被一波潮声送来了意料之外的小礼物。",
      body: "最早摆摊的瓷器匠人捡起一只磨得圆润的蓝玻璃瓶，里头没有写给谁的求救信，只有一卷被盐雾熏出浅褐边角的细纸，上面画着三条交错的灯塔光弧，旁边还用炭笔标了几个小星星。围上来的摊主与旅客你一言我一语地端详了半晌，谁也没拆开瓶口的细麻绳，最后商量好把它挂在了市集入口的木铃架下，当作今天的好兆头。风吹过时，玻璃瓶会轻轻磕到旁边的贝壳风铃，发出一声清脆又克制的叮响。",
      tail: "傍晚灯火亮起来的时候，不少路过的人都会放慢脚步多看它一眼，有人还往木架下放了一颗温热的小松果。",
    },
    {
      title: "晚风里的热糖栗小摊",
      lead: "入夜前的浅海市集向来最擅长用气味留住行人，今晚尤其热闹。",
      body: "一只平时只在冬至前后露面的铁锅被悄悄推了出来，砂砾在微火里翻动，把焦糖与炒栗的暖香顺着石板路一直送到码头的缆桩边。摊主是个说话不紧不慢的老人，总会在纸袋里多塞两颗裂口最漂亮的栗子，嘴上说是怕海风吹凉了份量不足。排队等候的居民里有人刚从温室值完班，有人抱着刚修好的旧提灯，大家也不急着往前挤，只一边搓着手哈气，一边聊着今天哪条巷子又新挂了一串暖白小灯。",
      tail: "等到最后一份纸袋递出去，海面上正好升起安静的潮雾，市集也随之褪去白日的匆忙，舒展成温柔的夜色。",
    },
    {
      title: "换物木牌与匿名小画",
      lead: "浅海市集南角那面贴满小木牌的公告板，今早不知被谁添了一张极精致的小画。",
      body: "画纸只有巴掌大，画的却是一盏停在浪尖上的纸灯笼，灯罩边角还仔细点了几颗微小的金色星点。背面没有署名，只写了一句「若今日心情不错，欢迎拿一句有趣的话来换它」。到了午后，木牌下竟渐渐攒起一叠折得方方正正的便签——有人写下早起看见的彩虹云影，有人记下巷口小猫今天打了个特别长的哈欠，还有人认真写下「祝今天来逛市集的每一个人都遇上顺风」。",
      tail: "太阳落山时那张小画依然静静待在原地，只是被一圈温暖的字句围得满满当当，像一颗开在海边的小小星辰。",
    },
  ],
  lighthouse: [
    {
      title: "比平时多亮了半拍的引航光",
      lead: "傍晚换班时，星辉灯塔的守灯人发现顶层的老式铜钟比平时多敲了半拍，海湾里的光弧也因此多停留了一瞬。",
      body: "他原以为是齿轮进了细沙，提着油灯沿螺旋石阶一级级检查上去，却看见镜组边缘停着两只浑身沾满星尘的小飞蛾，正安安静静地借着余温烘干翅膀。守灯人没舍得惊动它们，索性拿来一块软绒布挡住了半边直射灯罩，让光束转成更柔和的琥珀色，缓缓扫过远处的雾海与礁石。从岸上望去，今晚的塔灯仿佛学会了呼吸，每一次掠过海面都带着一点难得的温柔停顿。",
      tail: "第二天清晨，玻璃窗台上只剩几粒细小的银色鳞粉，而这一晚归航的船夫都说，这是最让人安心的一次靠岸。",
    },
    {
      title: "塔顶风向标上的红丝带",
      lead: "黎明前第一班风刚越过断崖，灯塔顶端的铜质风向标就系上了一根谁也没见过的淡红丝带。",
      body: "丝带不长，却恰好能在每一次转向时画出优雅的小弧线。值夜的观察员翻遍了交接簿，才在角落里找到一行铅笔小字——那是前一天来做例行校对的小学徒留下的，说自己老是分不清季风从哪个方向转进来，绑一根轻一点的布条，隔着三条街也能一眼看明白。风向标带着这抹鲜亮却不刺眼的颜色转了一整天，连带让冷清的高塔多出了几分鲜活的人情味。",
      tail: "后来没人提过要解开它，那根被海风吹得微微毛边的丝带，反倒成了灯塔最受居民喜欢的路标之一。",
    },
    {
      title: "雾海里的旧铜铃回音",
      lead: "今天午后，星辉灯塔底层的观景廊收到了一阵不知来自何方的清越铃声。",
      body: "观察员扶着微凉的石栏向外张望，雾带在半空中舒卷如纱，远处看不清航道尽头，却能清楚数出每隔七秒就荡过来一声短促而干净的铜铃。翻查旧航志后才恍然大悟：那是多年前搁置在西侧浅礁上的旧信标浮筒，每逢气压微妙变化、潮汐推到特定高度时，藏在浮筒里的铜舌便会自己轻轻晃动，替早已停用的旧航线报一声平安。听清来历后，塔里的几名年轻学徒都安静下来，认真把这阵古老的节奏录进了今日的气象册。",
      tail: "傍晚潮退之后铃声渐渐歇了，但石廊里依旧留着那份跨越了岁月的悠长回响。",
    },
  ],
  greenhouse: [
    {
      title: "提前吐芽的夜光苔藓",
      lead: "高空温室三号玻璃穹顶下的湿度表刚跳了一格，园丁就在阴凉石槽里撞见了一小片惊喜。",
      body: "几株本来要等到下一个节气才会舒展叶脉的夜光苔藓，不知是不是沾了近来饱满的对话养料，竟在今天清晨提前抽出了一层毛茸茸的新绿。阳光穿过穹顶上方略带雾气的玻璃，把每一片叶尖都照得像浸过蜜水的玉石，凑近还能嗅到一股极淡的雨后青草气息。园丁小心地替它们搭起一圈矮矮的竹栅栏，又在旁边挂了一张手写卡片，请所有来参观的居民把脚步放轻一些。",
      tail: "到了入夜关灯的时候，这方小小石槽自己浮起了柔和的青白微光，替整个温室省下了一盏夜巡灯。",
    },
    {
      title: "玻璃窗上的云影速写",
      lead: "今天的高空温室比平日更适合发呆——因为一整片厚实的白云恰好贴着西侧穹顶慢慢漂过。",
      body: "阳光被云层揉成柔软的浅金块，在湿润的红砖地面上缓慢移动，连带着爬满铁架的常春藤都像是被按了慢放键。午休时几位轮值的年轻园丁搬来几张矮木凳，拿旧账本背面蘸着淡炭笔，比赛谁能最快画出窗外云朵飘走前的模样。有人把它画成打盹的胖猫，有人画成掀开的棉被，还有人认真勾出了一座浮在半空的小房子。",
      tail: "等云团彻底散开、风重新变得澄澈时，这几页潦草却温暖的速写已经被大家笑闹着夹进了温室的公共值班簿里。",
    },
    {
      title: "多出来的一盆小薄荷",
      lead: "温室东角的花架今早莫名其妙多了一只素陶小盆，里头栽着一丛精神抖擞的细叶薄荷。",
      body: "花盆底下压着一张折了三道的便签纸，写着「家里阳台的薄荷太能长了，分一盆来温室里给值夜班的人闻闻香味吧」。叶面上还挂着清晨新喷的水珠，在柔和的天光下微微发亮。守夜的园丁把小盆挪到了最容易吹过穿堂风的窗沿，每逢雾气略重、让人容易打盹的时候，只要伸手轻轻拂过叶片，清冽干净的草木香就会一下子散开在安静的空气里。",
      tail: "这份没有署名的心意没有惊动任何人，却让接下来好几天的夜班值守都显得分外轻盈。",
    },
  ],
  archive: [
    {
      title: "石阶缝里的新旧铭文",
      lead: "旧档案街的抄写员照例清扫中央石阶时，在背阴的台阶缝里重新读出了一行被青苔遮住多年的旧字。",
      body: "他用软毛刷仔细拂去干枯的叶片与细尘，露出的并不是什么宏大的誓言，只是一句简短却让人心头一软的日常记录——「那日微风正好，我们在这里聊了很久的天，连灯亮了都没有察觉」。这句字迹并不算工整，收笔处还带着一点仓促的弧度，却奇异地与近来大家留下的许多收藏片段呼应了起来。抄写员没有用漆去描重它，只在石阶旁的小灯柱上多挂了一块薄薄的铜牌，好让后来经过的人懂得停下脚步低头看看。",
      tail: "真正的记忆向来不需要高声宣读，只需安静地躺在石阶缝里，就能在某次重逢的午后重新发光。",
    },
    {
      title: "晚钟前多出的那三分钟",
      lead: "今天旧档案街的古老钟楼不知受了什么温和气流的推动，比往常晚了整整三分钟才敲响暮钟。",
      body: "起初没人慌张，反而不少人乐呵呵地借着这意外多出来的小小空隙，把手头原本收尾匆忙的事做得从容了一些：书店老板终于把最后一排诗集按色系理顺，邮差把被风吹歪的信箱门仔细拧紧，街角那位老奶奶也刚好赶在钟响前把最后一壶桂花茶拎回了屋。等到低沉厚重的铜钟声终于荡开在黄昏空气里时，整条长街竟显出一种罕见的安详与满足。",
      tail: "钟楼修缮师傅检查后笑着记下一笔：「发条毫无故障，或许只是时间今天也想陪大家多待一会儿。」",
    },
    {
      title: "旧木柜里的丝绒书签",
      lead: "午后整理收藏匣的时候，旧档案街的管理员在最底层抽屉里摸出了一枚几乎被遗忘的深蓝丝绒书签。",
      body: "书签尾端缀着一粒磨得发亮的米色小珠，摸起来仍旧柔软干燥，里头隐约藏着一股旧纸张与淡淡松烟的香气。它既没有夹在厚重的法典里，也没有留在热门的故事集中，而是静静躺在一本空白页比写满的页数还多的备忘册当中。管理员小心翼翼地拍去细灰，没有把它扔进废品筐，而是重新放回柜台最顺手的位置，等待哪位需要记录新故事的居民随时把它领走。",
      tail: "窗外阳光正好斜切进长廊，在木桌面上投下一道温柔明亮的光带，仿佛替这枚老书签重新按下了开始键。",
    },
  ],
};

const STORY_CHAINS: ReadonlyArray<{
  id: string;
  title: string;
  steps: ReadonlyArray<{ chapter: string; summary: string; body: string }>;
}> = [
  {
    id: "clock_bird",
    title: "钟楼铜鸟连载",
    steps: [
      {
        chapter: "其一 · 落脚",
        summary: "一只银灰小鸟停在旧钟楼的铜针上，怎么赶也不肯飞走。",
        body: "清晨第一声风声掠过旧档案街时，有人抬头发现钟楼正北的铜质分针上多了一只银灰色的小鸟。它羽毛蓬松得像一颗小小的雾团，歪着脑袋听了一整天齿轮咬合的轻响，无论路过的人怎么轻声打招呼，它都只是抖抖翅膀换个姿势，稳稳当当待在原地。起初大家以为它只是飞累了暂歇一宿，没想到直到暮钟敲响、整条长街亮起昏黄路灯，它依然把脑袋埋进羽翼里睡得香甜。守楼的老匠人特意把擦拭窗棱的动静放轻了大半，在当天的日志末尾画了一只圆滚滚的小鸟印记。",
      },
      {
        chapter: "其二 · 筑巢",
        summary: "铜鸟衔来了几根淡金星尘丝线，在钟楼檐角搭起了小小的窝。",
        body: "三天之后的清晨，那只银灰小鸟不仅没有离开，还不知从哪儿衔回了几根闪着柔和微光的星尘细线，以及温室掉落的柔软枯苔。它一遍遍往返于钟楼檐角与高空之间，笨拙却异常认真地编起了一座只够自己蜷缩的小巢。楼下街巷的居民不知不觉养成了抬头望一眼的习惯，有人甚至悄悄在窗台外摆了一碟干净的清水和几粒碎米。到了午后阳光最温柔的时段，这只小鸟会蹲在巢边理毛，偶有微风经过，几缕发光的细丝就跟着轻轻晃荡，像是给古老的钟楼添了一枚可爱的发卡。",
      },
      {
        chapter: "其三 · 合鸣",
        summary: "暮钟敲响的瞬间，铜鸟跟着清脆地鸣叫了一声，从此成了报时伙伴。",
        body: "终于在第七个黄昏，暮钟那声浑厚绵长的嗡鸣刚刚荡开在空气里，檐角上的小巢里便飞出了一声清亮干净的鸟鸣，恰好严丝合缝地接在了钟声的尾音之后。街角停步的路人都忍不住抬起头相视一笑，原本有些单调沉稳的报时声，一下子多出了灵动鲜活的尾巴。老匠人把这一幕郑重其事地誊抄进了城邦年鉴，写着：「钟楼新添了一位不领薪水的报时员，只要这里始终有温暖的灯火与交谈，它大概就愿意一直留在这片屋檐下。」",
      },
    ],
  },
  {
    id: "paper_boat",
    title: "纸船漂流记",
    steps: [
      {
        chapter: "其一 · 出航",
        summary: "一只折工精致的浅蓝纸船顺着浅海微潮漂出，船舱里藏着一颗玻璃珠。",
        body: "浅海市集清晨开市前，守港的少年在水边发现了一只顺着退潮缓缓漂来的浅蓝纸船。船身折得棱角分明，边角居然没有被海水泡软，像是被一层淡淡的蜡光细细护住。凑近一瞧，小小的船舱里稳稳躺着一颗透亮的米色玻璃珠，在初升的天光里折射出温柔的光晕。少年没有把它捞上岸留作私藏，而是小心翼翼地用木桨引开礁石，轻轻推了它一把，让这只载着未知祝福的小船继续顺着柔和的海流向前漂去，消失在波光粼粼的弯道后。",
      },
      {
        chapter: "其二 · 转递",
        summary: "隔天纸船竟然漂过了灯塔礁石，船舱里悄悄多了一片干燥的樱色花瓣。",
        body: "谁也没想到，第二天午后星辉灯塔底层的观潮员竟在避风的浅湾里又遇上了这只浅蓝纸船。更奇特的是，除了那颗安静的玻璃珠外，船舱一角还多出了一片边沿微微卷曲的樱色花瓣——显然在经过某片海岸时，有谁善意地替它添了一点旅途的纪念。观潮员会心一笑，顺手从口袋里摸出一粒打磨光润的小贝壳放进船尾，把船身扶正后重新送回水流之中，还在值班记录本的空白处记下了这次奇妙的偶遇。",
      },
      {
        chapter: "其三 · 归港",
        summary: "绕行整整一圈后，满载小礼物的纸船安静停回了市集最初的木栈道边。",
        body: "第三天傍晚，灯火一盏盏沿着海岸亮起时，守港的少年在最初出发的木栈道边听见了一声极轻的叩击。低头一看，那只熟悉的浅蓝纸船绕过了半个星球的海湾，竟然稳稳当当停回了原点，小小的船舱里此刻已经挤满了玻璃珠、樱色花瓣、小贝壳、半截淡紫丝带与一粒松果。没人知道它这一路究竟遇见了多少善良的手，但市集里的大家默契地为它搭起了一只透明玻璃罩，把它安放在最醒目的木架上，当作整座城邦最温柔的漂流见证。",
      },
    ],
  },
];

const CHOICE_POOL: ReadonlyArray<Omit<StardwellPendingChoice, "id" | "characterId" | "createdAt">> = [
  {
    choiceKey: "midnight_bell",
    title: "钟楼晚钟的节奏",
    prompt: "旧档案街的晚钟向来在九点整敲响，但近来不少散步的居民希望能把余韵留给更安静的深夜，或提前一点催大家早些歇息。你倾向怎么调整？",
    optionA: {
      label: "提前半小时响",
      effect: "能源 +2 · 幸福 +2 · 星尘 +8",
      outcome: "晚钟提前半小时温柔荡开，街巷里的工坊与市集早早收拢灯火，能源储备悄悄多留了一份余量，居民也多了一小段安稳静谧的睡前时光。",
      delta: { eco: 0, eng: 2, hap: 2 },
      dust: 8,
    },
    optionB: {
      label: "照旧保留原样",
      effect: "生态 +2 · 幸福 +3 · 星尘 +8",
      outcome: "熟悉的九点钟声照旧回荡在暮色里，所有习惯了这阵节奏的居民都安心地笑了笑。连檐角栖息的飞鸟都按老规矩舒展了一下翅膀，夜空与城邦保持着恰到好处的默契。",
      delta: { eco: 2, eng: 0, hap: 3 },
      dust: 8,
    },
  },
  {
    choiceKey: "roof_cat",
    title: "市集屋顶的常客",
    prompt: "一只圆滚滚的橘白小猫近来天天趴在浅海市集的篷布顶上晒太阳，摊主们正商量要不要替它搭个正经小窝，还是让它自由漫游。",
    optionA: {
      label: "搭个软篷小窝",
      effect: "幸福 +4 · 星尘 +10",
      outcome: "几个手巧的木匠凑了几块边角料与旧绒布，在背风的屋檐下搭出一座温暖的小猫屋。当晚它便理直气壮地蜷了进去，引来路过的居民轮流小声打招呼，整条街的笑意都比平日浓了几分。",
      delta: { eco: 0, eng: 0, hap: 4 },
      dust: 10,
    },
    optionB: {
      label: "只留一碟清水",
      effect: "生态 +3 · 幸福 +2 · 星尘 +8",
      outcome: "大家决定不打扰它自由来去的脾气，只在石阶阴凉处放了一只稳稳的粗陶水碟。小猫依旧时常在屋顶与花架间轻盈穿梭，偶有晴午会落下来慢条斯理地喝上两口，与整座城邦维持着刚刚好的分寸。",
      delta: { eco: 3, eng: 0, hap: 2 },
      dust: 8,
    },
  },
  {
    choiceKey: "comet_dust",
    title: "收集漂落的星尘",
    prompt: "近来外层星环抖落了一批柔和的碎屑微光，一部分落在高空温室顶部，一部分停在灯塔崖边。你想把它们引去哪一处？",
    optionA: {
      label: "引去高空温室",
      effect: "生态 +4 · 星尘 +10",
      outcome: "细碎微光被轻柔地收集进温室的水雾循环里，第二天一早，好几株喜阴的苔藓与嫩芽都舒展出了格外出挑的嫩绿光泽，玻璃穹顶内仿佛多了一场永不落幕的微雨。",
      delta: { eco: 4, eng: 0, hap: 0 },
      dust: 10,
    },
    optionB: {
      label: "留给星辉灯塔",
      effect: "能源 +4 · 星尘 +10",
      outcome: "灯塔守灯人把这些温柔的星屑封进了备用聚光镜槽里，整座塔台的储能表立刻跳升了一格。入夜之后，远海的航船隔着厚雾都能望见那道格外清朗温和的光束。",
      delta: { eco: 0, eng: 4, hap: 0 },
      dust: 10,
    },
  },
];

const REQUEST_POOL: ReadonlyArray<Omit<StardwellResidentRequest, "id" | "characterId" | "createdAt">> = [
  {
    requestKey: "greenhouse_lamp",
    district: "高空温室",
    title: "苔藓苗床补光",
    speaker: "值夜园丁",
    quote: "云层连着厚了几天，三号苗床的夜光苔藓有点打蔫，能拨一点闲置养料替它们续上暖灯吗？",
    cost: 12,
    rewardDust: 10,
    delta: { eco: 3, eng: 0, hap: 2 },
    fulfilledText: "暖光沿着玻璃穹顶一层层铺下来，不出半天，石槽里的新绿就重新舒展开毛茸茸的叶片。园丁笑着在值班簿上记下一笔：「多亏拨来的这一份余料，今晚整座温室都亮堂了许多。」",
  },
  {
    requestKey: "market_lantern",
    district: "浅海市集",
    title: "湾岸旧灯换纸",
    speaker: "纸灯匠人",
    quote: "海风吹脆了几盏夜摊的旧灯罩，想拿点余料补一批耐湿的薄宣纸，顺便把栈道转角也照亮。",
    cost: 15,
    rewardDust: 12,
    delta: { eco: 0, eng: 1, hap: 4 },
    fulfilledText: "新糊上的淡杏色灯纸很快沿着木栈道挂成一排，傍晚海风再吹起来时，每一盏灯都透出柔和又结实的暖意。逛夜市的居民纷纷夸今晚的路面格外让人安心。",
  },
  {
    requestKey: "lighthouse_lens",
    district: "星辉灯塔",
    title: "主镜拭尘保养",
    speaker: "守灯学徒",
    quote: "雾季快到了，塔顶镜组边缘沾了些细星尘，拨点养料做一次细致擦拭，归航的光弧会更稳。",
    cost: 14,
    rewardDust: 11,
    delta: { eco: 1, eng: 3, hap: 1 },
    fulfilledText: "镜片被软绒布细细拭净后，夜晚的光束一下子变得清亮而温润，连远礁边的浪花都能映出一线淡银微光。学徒把抹布叠得整整齐齐，冲着窗外轻轻行了个礼。",
  },
  {
    requestKey: "archive_binding",
    district: "旧档案街",
    title: "修补旧收藏册",
    speaker: "抄写员",
    quote: "最近常有居民来翻旧铭文，几本线装册子的脊线有点松了，拨点余料替它们重新装订吧。",
    cost: 10,
    rewardDust: 9,
    delta: { eco: 1, eng: 0, hap: 3 },
    fulfilledText: "松脱的册页被稳稳理齐，换上了结实的米色棉线与深蓝布脊。以后无论过多少个节气，这些值得留念的片段都会完好无损地躺在木架上。",
  },
];

export function generateOfflineBriefing(ctx: NarrativeCtx, offlineHours: number): StardwellChronicleRecord {
  const span = offlineHours >= 24
    ? `${Math.floor(offlineHours / 24)} 天`
    : `${Math.max(1, Math.round(offlineHours))} 小时`;
  const flavor = extractWorldBookFlavor(ctx.worldBookIds);
  const wDetail = getWeatherImpactDetail(ctx.weather.condition);
  const district = pick(CITY_DISTRICTS, ctx.seed + Math.floor(offlineHours));
  const scene = pick(DISTRICT_SCENES[district.id], ctx.seed + Math.floor(offlineHours * 3));

  const summary = `阔别 ${span}，${district.name}「${scene.title}」悄然发生；人口 ${ctx.metrics.populationLabel}，生态 ${ctx.metrics.ecology}%。`;
  const expandedDetail = [
    `自上一次打开星历已经过去了约 ${span}。在这段你忙于现实生活的空隙里，${ctx.planetName}并没有匆匆赶路，而是顺着原本柔和的节奏安静运转着。${skyVisualLine(ctx)}，大气中正停着「${ctx.weather.label}${ctx.weather.tempC !== undefined ? ` ${ctx.weather.tempC}°C` : ""}」的天气——${wDetail.headline}。节气已步入「${ctx.almanac.solarTerm.name}」，${ctx.almanac.solarTerm.mood}。`,
    `${district.name}在这段时间里留下一则小奇闻，题作「${scene.title}」。${scene.lead}${scene.body}${scene.tail}`,
    `${buildWorldBookParagraph(flavor, ctx.seed + Math.floor(offlineHours))} 综合这段时间的沉淀，目前城邦常住人口维持在 ${ctx.metrics.populationLabel}，生态 ${ctx.metrics.ecology}%、能源 ${ctx.metrics.energy}%、幸福 ${ctx.metrics.happiness}%，状态为「${ctx.metrics.activityLabel}」。${ctx.recentFavCount > 0 ? `旧档案街仍替你稳稳收着 ${ctx.recentFavCount} 段珍贵收藏，没有一丝褪色。` : "城邦也耐心地替你留着干净的书页，随时等候新的对话与收藏。"}`,
    `以上演进完全由本地推演完成，不会扣减任何真实聊天统计或成长值；若想顺手玩点添头互动，可以切到「城邦」页查看此刻的小抉择与居民需求。`,
  ].join("\n\n");

  return {
    id: makeId("off"),
    characterId: ctx.characterId,
    badge: "离线推演",
    title: `阔别 ${span} 后的星历纪要`,
    summary,
    expandedDetail,
    kind: "offline",
    district: district.name,
    createdAt: nowIso(),
  };
}

export function generateDistrictObservation(
  ctx: NarrativeCtx,
  districtId: CityDistrictId,
  storyProgress: Record<string, number>,
): {
  record: StardwellChronicleRecord;
  chainAdvanced?: { chainId: string; step: number };
  maybeChoice?: StardwellPendingChoice;
  maybeRequest?: StardwellResidentRequest;
} {
  const flavor = extractWorldBookFlavor(ctx.worldBookIds);
  const district = CITY_DISTRICTS.find(d => d.id === districtId) ?? CITY_DISTRICTS[0];
  const wDetail = getWeatherImpactDetail(ctx.weather.condition);
  const roll = Math.random();

  let record: StardwellChronicleRecord;
  let chainAdvanced: { chainId: string; step: number } | undefined;

  const availableChains = STORY_CHAINS.filter(c => (storyProgress[c.id] ?? 0) < c.steps.length);
  if (availableChains.length > 0 && roll < 0.34) {
    const chain = pick(availableChains, ctx.seed + Date.now());
    const idx = storyProgress[chain.id] ?? 0;
    const step = chain.steps[idx] ?? chain.steps[0];
    chainAdvanced = { chainId: chain.id, step: idx + 1 };
    const expandedDetail = [
      `${skyVisualLine(ctx)}。在${ctx.almanac.solarTerm.name}的「${ctx.weather.label}」天色下，一段连续的小故事刚刚翻到了新的一页——《${chain.title} · ${step.chapter}》。`,
      `${step.body}`,
      `${wDetail.cityEffect}${buildWorldBookParagraph(flavor, ctx.seed + idx + Date.now())}`,
      `记事末尾，观察员顺手抄下此刻城邦读数：人口 ${ctx.metrics.populationLabel}，生态 ${ctx.metrics.ecology}%，能源 ${ctx.metrics.energy}%，幸福 ${ctx.metrics.happiness}%。这一章已经稳稳存进你的星历卷册里，下一次再来巡看城区时，或许还能撞见它的后续。`,
    ].join("\n\n");
    record = {
      id: makeId("chain"),
      characterId: ctx.characterId,
      badge: `连载 · ${district.name}`,
      title: `${chain.title}（${step.chapter}）`,
      summary: step.summary,
      expandedDetail,
      kind: "chain",
      district: district.name,
      createdAt: nowIso(),
    };
  } else {
    const scene = pick(DISTRICT_SCENES[district.id], ctx.seed + Math.floor(Date.now() / 1000) + Math.floor(Math.random() * 99));
    const expandedDetail = [
      `本轮观测镜头轻轻落在了「${district.name}」（${district.subtitle}）。${skyVisualLine(ctx)}，眼下正值${ctx.almanac.solarTerm.name}，天色呈「${ctx.weather.label}」——${wDetail.headline}。`,
      `「${scene.title}」：${scene.lead}${scene.body}${scene.tail}`,
      `${wDetail.cityEffect} ${buildWorldBookParagraph(flavor, ctx.seed + Math.floor(Date.now() / 1000))}`,
      `离开${district.name}前，街角灯影与潮汐依旧安稳如常。此刻城邦总人口 ${ctx.metrics.populationLabel}，生态 ${ctx.metrics.ecology}%，能源 ${ctx.metrics.energy}%，幸福 ${ctx.metrics.happiness}%，${ctx.recentFavCount > 0 ? `而你保存的 ${ctx.recentFavCount} 段对话收藏依然安静地照亮着旧档案街的橱窗。` : "城邦也照例替你的下一次到来留好了一盏温柔的小灯。"}`,
    ].join("\n\n");
    record = {
      id: makeId("city"),
      characterId: ctx.characterId,
      badge: district.name,
      title: scene.title,
      summary: scene.lead,
      expandedDetail,
      kind: "city",
      district: district.name,
      createdAt: nowIso(),
    };
  }

  let maybeChoice: StardwellPendingChoice | undefined;
  if (Math.random() < 0.35) {
    const tpl = pick(CHOICE_POOL, ctx.seed + Math.floor(Math.random() * 100));
    maybeChoice = {
      ...tpl,
      id: makeId("choice"),
      characterId: ctx.characterId,
      createdAt: nowIso(),
    };
  }

  let maybeRequest: StardwellResidentRequest | undefined;
  if (Math.random() < 0.4) {
    const tpl = pick(REQUEST_POOL, ctx.seed + Math.floor(Math.random() * 100));
    maybeRequest = {
      ...tpl,
      id: makeId("req"),
      characterId: ctx.characterId,
      createdAt: nowIso(),
    };
  }

  return { record, chainAdvanced, maybeChoice, maybeRequest };
}

export function buildChoiceResolutionLog(
  ctx: NarrativeCtx,
  choice: StardwellPendingChoice,
  chosen: StardwellChoiceOption,
): StardwellChronicleRecord {
  const flavor = extractWorldBookFlavor(ctx.worldBookIds);
  const expandedDetail = [
    `关于「${choice.title}」的城邦议题，你最终拍板选择了「${chosen.label}」（${chosen.effect}）。消息很快从旧档案街的公告板传到四个城区，大家没有繁琐的争论，只各自带着笑意照着新的决定忙碌起来。`,
    `${choice.prompt}\n\n执行之后的结果比预想中更加熨帖：${chosen.outcome}`,
    `${skyVisualLine(ctx)}。${buildWorldBookParagraph(flavor, ctx.seed + choice.title.length)}`,
    `这项拍板已经作为一段轻巧的星历注脚存留下来，奖励的星尘也已计入档案；最重要的是，它完全不会干扰你的真实对话统计、收藏或成长进度。`,
  ].join("\n\n");
  return {
    id: makeId("chg"),
    characterId: ctx.characterId,
    badge: "城邦抉择",
    title: `${choice.title} → ${chosen.label}`,
    summary: chosen.outcome,
    expandedDetail,
    kind: "choice",
    createdAt: nowIso(),
  };
}

export function buildRequestFulfilledLog(
  ctx: NarrativeCtx,
  req: StardwellResidentRequest,
): StardwellChronicleRecord {
  const flavor = extractWorldBookFlavor(ctx.worldBookIds);
  const expandedDetail = [
    `你在「城邦」页向${req.district}的「${req.title}」拨付了 ${req.cost} 份闲置余料（来自独立的玩法余额，未扣减任何真实聊天条数、收藏数或成长阶段）。`,
    `${req.speaker}此前留言说：“${req.quote}”\n\n余料送达之后，${req.fulfilledText}`,
    `${skyVisualLine(ctx)}。${buildWorldBookParagraph(flavor, ctx.seed + req.cost)}`,
    `作为回礼，居民们回赠了 ${req.rewardDust} 份星尘并提升了城邦指数（生态 ${req.delta.eco >= 0 ? `+${req.delta.eco}` : req.delta.eco}、能源 ${req.delta.eng >= 0 ? `+${req.delta.eng}` : req.delta.eng}、幸福 ${req.delta.hap >= 0 ? `+${req.delta.hap}` : req.delta.hap}）。这些小小往来只是一碟温柔的添头，随时想停就停、想玩再来。`,
  ].join("\n\n");
  return {
    id: makeId("reqlog"),
    characterId: ctx.characterId,
    badge: "居民需求",
    title: `${req.district} · ${req.title}（已办妥）`,
    summary: req.fulfilledText,
    expandedDetail,
    kind: "request",
    district: req.district,
    createdAt: nowIso(),
  };
}
