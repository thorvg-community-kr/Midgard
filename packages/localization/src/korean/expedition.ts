import type { Phrases } from '../phrases';

/** Dungeon sieges and historical expedition messages. */
export const expeditionPhrases: Phrases = {
  'No settler is available to attack.': '지금 공격할 수 있는 정착민이 없습니다.',
  'Attack dungeon': '던전 공격',
  'No path to the dungeon': '던전까지 갈 수 있는 길이 없습니다',
  'Defenders left: {0}': '남은 수비 몬스터 {0}마리',
  'Dungeon rises in {0}s': '던전 부활까지 {0}초',
  'The guardian is rising': '수호자가 깨어납니다',
  'Defeat the guardian and its brood before the dungeon rises again.': '던전이 부활하기 전에 수호자와 그 무리를 모두 처치하세요.',
  'Raiders pour out of this dungeon and march on the camp. Press Attack to send your fighters.': '이 던전에서 습격대가 쏟아져 나와 캠프로 향합니다. 공격을 누르면 전투원이 출발합니다.',
  'The falling stones push everyone back. The guardian and its brood will rise from the marked ground.': '무너진 돌이 주변 유닛을 밀어냅니다. 바닥에 새겨진 소환진에서 수호자와 그 무리가 나옵니다.',
  'When the guardian marks the ground, move your residents out of the ring before the blow lands.': '수호자가 땅에 원을 그리면 내려치기 전에 정착민을 원 밖으로 이동시키세요.',
  'Smelt iron ore for the smithy. Mine it in the snowy hills or win it by sealing a dungeon.': '눈 덮인 언덕에서 철광석을 캐거나 던전을 봉인해 얻은 뒤 제련하세요.',
  'Seal a dungeon and gather 8 residents. Upgrade the smithy with 20 gold, 8 planks and 8 cut stone to forge iron gear.': '던전을 봉인하고 정착민 8명을 모으세요. 금 20, 판재 8, 다듬은 돌 8로 대장간을 개량하면 철 장비를 만듭니다.',
  'Order three residents to attack the same dungeon and bring it down together.': '정착민 세 명에게 같은 던전을 공격하라고 명령해 함께 무너뜨리세요.',
  'Slay a dungeon guardian': '던전 수호자 처치',
  'Break the dungeon to summon its guardian. When it prepares a slam, move your residents off the marked ground.': '던전을 부수면 수호자가 소환됩니다. 내려치기를 준비하면 정착민들을 표시된 땅 밖으로 이동시키세요.',
  'Defeat the guardian and its entire brood before the dungeon rises again. Sealing it ends its raids and wins its hoard.': '던전이 부활하기 전에 수호자와 그 무리를 모두 처치하세요. 봉인하면 습격이 멈추고 보물을 얻습니다.',
  'Needs a mage tower, a guild and a sealed gate. Its standing stones draw more visitors to the settlement.': '마법사 탑과 길드, 봉인된 관문이 필요합니다. 선돌이 더 많은 방문객을 마을로 이끕니다.',
  "Ore for smelting iron.": "철을 제련하는 광석입니다.",
  'Dormant gate': '닫힌 관문',
  '{0} has opened': '관문 개방 · {0}',
  'A pack from {0} will raid Camp #{1} tonight': '오늘 밤 {0}의 몬스터 무리가 캠프 #{1}을 습격합니다',
  'A horde from {0} will raid Camp #{1} tonight': '오늘 밤 {0}의 대규모 무리가 캠프 #{1}을 습격합니다',
  'Brutes from {0} will raid Camp #{1} tonight': '오늘 밤 {0}의 거한들이 캠프 #{1}을 습격합니다',
  'One wing from {0} will raid Camp #{1} tonight': '오늘 밤 협공에 나선 {0}의 습격대가 캠프 #{1}을 노립니다',
  'Raiders from {0} march on Camp #{1}': '{0}의 습격대가 캠프 #{1}을 향해 출발했습니다',
  'At an open gate, choose a party and a floor. Destroy its dens and guardian to clear the floor.':
    '열린 관문에서 파티와 층을 고르세요. 그 층의 소굴을 모두 부수고 수호자를 쓰러뜨리면 돌파합니다.',
  'Gather fighters at the camp named in the warning before nightfall. A manned watchtower can help defend it.':
    '해가 지기 전에 예고에 나온 캠프로 전투원을 모으세요. 사람이 배치된 망루도 방어를 돕습니다.',
  'Plan an expedition': '원정 준비하기',
  'Click the gate, or the button below, to choose a party and a floor and set out.':
    '관문이나 아래 버튼을 눌러 파티와 층을 고르고 출발하세요.',
  'Find an open gate, choose three residents in the expedition window and set out.':
    '열린 관문을 찾아 원정 창에서 정착민 세 명을 고르고 출발하세요.',
  'Each gate leads down, floor by floor, into a world beyond Midgard. Click a gate to choose a party and a floor, then destroy every den and the guardian of a floor to clear it.':
    '관문마다 한 층 한 층 내려가며 미드가르드 너머의 세계로 이어집니다. 관문을 눌러 파티와 층을 고른 뒤, 그 층의 소굴을 모두 부수고 수호자를 쓰러뜨리면 층을 돌파합니다.',
  'Beyond a gate already': '이미 관문 너머에 있습니다',
  'On the way to a gate': '관문으로 가는 중입니다',
  'Downed: must be raised first': '쓰러짐: 먼저 일으켜야 합니다',
  'Wounded: heals in {0} day': '부상: {0}일 뒤에 낫습니다',
  'Wounded: heals in {0} days': '부상: {0}일 뒤에 낫습니다',
  'Overwhelmed: resting until calm': '지침: 마음이 가라앉을 때까지 쉽니다',
  'This gate is not yet explored': '아직 탐험하지 않은 관문입니다',
  'Sealed: no raid leaves this gate and no party goes through it':
    '봉인됨: 이 관문에서는 습격도 나오지 않고 파티도 지나갈 수 없습니다',
  'Selected ({0})': '선택한 정착민 ({0})',
  'Group {0}': '{0}번 부대',
  'A party fights beyond this gate on floor {0}; those you send now join it.':
    '파티가 이 관문 너머 {0}층에서 싸우고 있습니다. 지금 보내는 정착민은 그 파티에 합류합니다.',
  'Set out': '출발',
  'Set out ({0})': '출발 ({0})',
  'Send to join': '합류시키기',
  'Send to join ({0})': '합류시키기 ({0})',
  'Close': '닫기',
  'Enter sets out': '엔터 키로 출발',
  'Escape closes': '이스케이프 키로 닫기',
  'Previous': '이전',
  'More ({0})': '더 보기 ({0})',
};
