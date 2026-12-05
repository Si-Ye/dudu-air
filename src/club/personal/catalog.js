const item = (id, name, colors, cut) => Object.freeze({ id, name, colors: Object.freeze(colors), cut });
const none = item('none', '原版无装饰', []);

export const WARDROBE = Object.freeze({
  skin: Object.freeze([
    item('classic', '经典金黄', [0xffcf38, 0xffeab0]),
    item('vanilla', '香草奶油', [0xe4b680, 0xffefd6]),
    item('peach', '蜜桃', [0xf99788, 0xffddbc]),
    item('chestnut', '栗子', [0xbc753d, 0xf4c284]),
    item('lilac', '暮山紫', [0xad93c9, 0xeee4ff]),
    item('jade', '青瓷', [0x7db6a9, 0xd6f2df]),
    item('cloud', '晴空蓝', [0x7cafd1, 0xd5e9f6]),
    item('cocoa', '热可可', [0x875449, 0xd8a38b]),
  ]),
  hat: Object.freeze([
    none,
    item('aviator', '皮革飞行帽', [0x7e482f, 0xd5a36f]),
    item('sunhat', '海草遮阳帽', [0xd8b578, 0x327c81]),
    item('beanie', '雪线毛线帽', [0x45667d, 0xcddde3]),
    item('cap', '机库鸭舌帽', [0x344859, 0xd88f58]),
    item('sleepcap', '小月亮睡帽', [0x9a82be, 0xf4da86]),
    item('beret', '特技队贝雷帽', [0xa24345, 0xffde96]),
  ]),
  accessory: Object.freeze([
    none,
    item('goggles', '铜框飞行镜', [0x543b30, 0xbc824d, 0x6ca8b2]),
    item('flower', '鸡蛋花发夹', [0xffefd3, 0xe9914d]),
    item('earmuffs', '保暖耳罩', [0xac4f48, 0xf3d3b4]),
    item('bow', '小领结', [0x2b6972, 0xd6ab5b]),
    item('spectacles', '圆框眼镜', [0x7c5940, 0xeec084]),
    item('star', '星星别针', [0xf6ce68, 0xc4814e]),
    item('bandana', '短系颈巾', [0x96524d, 0xffe7bd]),
    item('headset', '单耳无线电', [0x2f4353, 0x86bcb4]),
  ]),
  top: Object.freeze([
    none,
    item('bomber', '皮革飞行夹克', [0x885235, 0xd5aa78, 0x5a3631], 1),
    item('sailor', '海魂衫', [0xffedcf, 0x337c8a, 0xe9b854], 2),
    item('puffer', '雪线保暖衣', [0x6b8d9f, 0xd4e7e0, 0xb36153], 3),
    item('overalls', '机库背带衣', [0x395d71, 0xa0c9ca, 0xe0a659], 4),
    item('pajamas', '月亮睡衣', [0xa791c4, 0xffdc85, 0xe9dcf1], 5),
    item('jersey', '特技队飞行服', [0xa94d49, 0xffebbc, 0x383c56], 6),
  ]),
  pants: Object.freeze([
    none,
    item('cargo', '卡其工装裤', [0xa47e54, 0x674d3e, 0xddba7a], 1),
    item('shorts', '海风短裤', [0x308d96, 0xf8db9d, 0x225d65], 2),
    item('thermal', '雪线长裤', [0x405e77, 0xb3dbe1, 0x293e57], 3),
    item('denim', '卷边牛仔裤', [0x3d6581, 0x9abacd, 0xddaa65], 4),
    item('check', '方格家居裤', [0x927fa9, 0xd6c1e1, 0x655575], 5),
  ]),
  shoes: Object.freeze([
    none,
    item('boots', '飞行系带靴', [0x774f3b, 0xe2b579, 0x4d382f], 1),
    item('deck', '甲板帆布鞋', [0x499790, 0xf5d99e, 0x2e6f70], 2),
    item('trail', '雪地防滑靴', [0x345c75, 0xcbddd7, 0x293f56], 3),
    item('sneakers', '拼色运动鞋', [0xe4c599, 0xaf5a52, 0x52768c], 4),
    item('slippers', '绒面拖鞋', [0xc298c9, 0xffd883, 0x846f9c], 5),
  ]),
  socks: Object.freeze([
    none,
    item('ribbed', '奶油罗纹袜', [0xeee2c4, 0xc49e75, 0xd7bf99], 1),
    item('striped', '水手条纹袜', [0xffedca, 0x3d8790, 0x286271], 2),
    item('wool', '雪纹厚袜', [0x9fbdc9, 0xe9f2ec, 0x658aab], 3),
    item('ankle', '船袜', [0xf5e3b4, 0xde856a, 0xbb754e], 4),
    item('spots', '软糖点点袜', [0xc4a1ce, 0xf4d88d, 0x9e82a9], 5),
  ]),
});

export const SLOT_LABELS = Object.freeze({ skin: '皮肤', hat: '帽子', accessory: '配饰', top: '上衣', pants: '裤子', shoes: '鞋子', socks: '袜子' });
export const DEFAULT_APPEARANCE = Object.freeze(Object.fromEntries(Object.entries(WARDROBE).map(([slot, [first]]) => [slot, first.id])));

export const LIVERIES = Object.freeze([
  item('classic', '经典红白', [0xffedcb, 0xe14d2d, 0x203c4a, 0xe6ae61]),
  item('seabreeze', '海风巡航', [0xf0f0d9, 0x478aaf, 0x244f67, 0xffcf82]),
  item('sunrise', '暖阳邮航', [0xffdf95, 0xe68a38, 0x5d4651, 0xf4bb5e]),
  item('mint', '薄荷邮鸽', [0xe5efd0, 0x6ba989, 0x365956, 0xffd787]),
  item('night', '星图夜航', [0xbdc7d8, 0x465371, 0x263347, 0xe6ae61]),
  item('display', '云雀表演队', [0xffedca, 0x9a4778, 0x41445c, 0xffd073]),
]);

export const THEMES = Object.freeze([
  ['aviation', '经典飞行员', 'classic', 'aviator', 'goggles', 'bomber', 'cargo', 'boots', 'ribbed'],
  ['island', '海岛度假', 'peach', 'sunhat', 'flower', 'sailor', 'shorts', 'deck', 'striped'],
  ['snow', '雪山探险', 'cloud', 'beanie', 'earmuffs', 'puffer', 'thermal', 'trail', 'wool'],
  ['workshop', '日常休闲', 'chestnut', 'cap', 'spectacles', 'overalls', 'denim', 'sneakers', 'ankle'],
  ['home', '软萌居家', 'lilac', 'sleepcap', 'star', 'pajamas', 'check', 'slippers', 'spots'],
  ['stunt', '特技飞行', 'vanilla', 'beret', 'headset', 'jersey', 'thermal', 'boots', 'striped'],
].map(([id, name, ...ids]) => Object.freeze({ id, name, appearance: Object.freeze(
  Object.fromEntries(Object.keys(WARDROBE).map((slot, i) => [slot, ids[i]])),
) })));

export function wardrobeItem(slot, id) {
  const options = WARDROBE[slot];
  return options.find(item => item.id === id) ?? options[0];
}

export function normalizeAppearance(value) {
  return Object.fromEntries(Object.keys(WARDROBE).map(slot => [slot, wardrobeItem(slot, value?.[slot]).id]));
}

export function liveryItem(id) {
  return LIVERIES.find(item => item.id === id) ?? LIVERIES[0];
}

export function normalizeLiveryId(id) {
  return liveryItem(id).id;
}

const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
const allowedName = /^[\p{L}\p{M}\p{N}\p{P}\p{S}\p{Zs}]+$/u;
const unsafeName = /[<>`\/\\\p{Default_Ignorable_Code_Point}]/u;

export function normalizePilotName(value) {
  if (typeof value !== 'string' || value.length > 160 || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(value)) return '';
  const name = value.normalize('NFKC').trim();
  if (!allowedName.test(name) || unsafeName.test(name)) return '';
  if (!/[\p{L}\p{N}\p{S}]/u.test(name) || [...(segmenter?.segment(name) ?? name)].length > 20) return '';
  return name;
}

const placeNames = ['海风', '金羽', '云间', '北岸', '午后', '星屿', '岸灯', '晨光'];
const pilotNames = ['小飞鸭', '邮差', '云雀', '红丝巾', '机长', '泡芙', '小燕', '巡航员'];

export function randomPilotName() {
  const pick = names => names[Math.floor(Math.random() * names.length)];
  return `${pick(placeNames)}${pick(pilotNames)}`;
}

export function randomAppearance() {
  return Object.fromEntries(Object.entries(WARDROBE).map(([slot, items]) => [slot, items[Math.floor(Math.random() * items.length)].id]));
}
