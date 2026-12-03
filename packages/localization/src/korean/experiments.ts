import type { Phrases } from '../phrases';

// The experiments behind their switches: the bosses and Odin's automatic skills.
export const experimentPhrases: Phrases = {
  Bosses: '우두머리',
  "Odin's skills": '오딘의 기술',
  'Merged gear and skills': '합체 장비와 기술',
  'Rime giant': '서리 거인',
  'A rime giant comes.': '서리 거인이 다가옵니다.',
  'A fragment of Ymir comes.': '이미르의 조각이 다가옵니다.',
  "A giant's cry rouses the horde. Strike a giant hard as it rears to cut its cry short.": '거인의 외침이 무리를 북돋웁니다. 거인이 몸을 젖힐 때 세게 내리쳐 외침을 끊으세요.',
  'The rime giant has fallen. Odin grows stronger.': '서리 거인이 쓰러졌습니다. 오딘이 더 강해집니다.',
  'The fragment of Ymir has fallen. Odin grows stronger.': '이미르의 조각이 쓰러졌습니다. 오딘이 더 강해집니다.',
  'Gungnir thrown': '궁니르 투척',
  'Odin throws his spear through a line of enemies by himself. Each level it flies farther, strikes harder and runs through more.':
    '오딘이 스스로 창을 던져 늘어선 적들을 꿰뚫습니다. 레벨마다 더 멀리 날고, 더 세게 치며, 더 많은 적을 꿰뚫습니다.',
  'Grasping roots': '움켜쥐는 뿌리',
  'When enemies crowd Odin, roots burst round him, hold them still a moment and hurt them.':
    '적이 오딘에게 몰려들면 그의 둘레로 뿌리가 솟아 적을 잠시 붙잡고 상처를 입힙니다.',
  'War cry': '전투의 함성',
  'Now and then Odin cries out, and the tree children near him strike faster for a while.':
    '오딘이 이따금 함성을 지르면 곁의 나무 아이들이 한동안 더 빨리 공격합니다.',
  'Chain lightning': '연쇄 번개',
  'Geri and Freki': '게리와 프레키',
  "Odin's two wolves fight beside him and come back after a while when they fall. Each level they bite harder, last longer and come back sooner.":
    '오딘의 늑대 두 마리가 곁에서 싸우고, 쓰러지면 잠시 뒤 돌아옵니다. 레벨마다 더 세게 물고, 더 오래 버티며, 더 빨리 돌아옵니다.',
  'The Valkyrie': '발키리',
  'A Valkyrie catches a fallen tree child and sets it down alive again, once for each. Each level she catches more a day and sooner.':
    '발키리가 쓰러진 나무 아이를 붙잡아 다시 살려 내려놓습니다. 아이마다 한 번뿐입니다. 레벨마다 하루에 더 많이, 더 빨리 붙잡습니다.',
  'Rune of Healing': '체력의 룬',
  'Rune of Health': '체력의 룬',
  'Rune of Mana': '마나의 룬',
  'Odin holds more mana, and more comes back to him.': '오딘이 더 많은 마나를 담고, 더 많은 마나가 돌아옵니다.',
  'Rune of Might': '힘의 룬',
  "Odin's spear strikes harder and reaches a little farther.": '오딘의 창이 더 세게 치고 조금 더 멀리 닿습니다.',
  'Rune of Attack Speed': '공격 속도의 룬',
  "Odin's blows come quicker.": '오딘의 공격이 더 빨라집니다.',
  'Rune of Movement Speed': '이동 속도의 룬',
  'Rune of Gathering': '수확의 룬',
  'Odin works faster, finds work farther off and draws in resources from farther away.':
    '오딘이 더 빨리 일하고, 더 멀리서 일감을 찾으며, 더 먼 곳의 자원을 끌어당깁니다.',
  'Training ground': '훈련장',
  'A training yard, where the tree children are made stronger with wood and stone.': '나무와 돌로 나무 아이들을 더 강하게 만드는 훈련장입니다.',
  Train: '훈련',
  'Nothing more to train now.': '지금은 더 훈련할 것이 없습니다.',
  'Lv {0} · {1} wood, {2} stone': 'Lv {0} · 나무 {1}, 돌 {2}',
  // The cost is a list ("Train: 30 wood, 15 stone"), which the phrase book splits before patterns: each piece is translated.
  'Train: {0}': '훈련: {0}',
  "Workers' drill": '일꾼 훈련',
  "Merged workers' skills come more often and work harder.": '합쳐진 일꾼의 기술이 더 자주, 더 힘차게 나옵니다.',
  "Warriors' drill": '전사 훈련',
  "Merged warriors' skills come more often and strike harder.": '합쳐진 전사의 기술이 더 자주, 더 세게 나옵니다.',
  "Archers' drill": '궁수 훈련',
  "Merged archers' skills come more often and strike harder.": '합쳐진 궁수의 기술이 더 자주, 더 세게 나옵니다.',
  "Mages' drill": '마법사 훈련',
  "Merged mages' skills come more often and strike harder.": '합쳐진 마법사의 기술이 더 자주, 더 세게 나옵니다.',
  "Breakers' drill": '분쇄병 훈련',
  "Merged breakers' skills come more often and strike harder.": '합쳐진 분쇄병의 기술이 더 자주, 더 세게 나옵니다.',
  "Odin's spear calls lightning that leaps from the enemy he strikes to more enemies.":
    '오딘의 창이 번개를 불러, 그가 친 적에게서 더 많은 적에게로 튀어 갑니다.',
  Ravens: '까마귀',
  'Two ravens fight beside Odin, flinging their feathers at the enemies. Each level they throw faster or throw more feathers.':
    '까마귀 두 마리가 오딘 곁에서 싸우며 적에게 깃털을 날립니다. 레벨마다 더 빨리 날리거나 더 많은 깃털을 날립니다.',
  'The first spear': '첫 번째 창',
  'When the day begins, Odin hurls his spear high over the field into the thick of the first enemies. Each level it strikes wider and harder.':
    '하루가 시작되면 오딘이 창을 들판 위로 높이 던져 처음 몰려오는 적들 한가운데에 꽂습니다. 레벨마다 더 넓게, 더 세게 칩니다.',
  'Mending pulse': '치유의 맥동',
  'Now and then Odin heals the hurt tree children near him, and himself a little.':
    '오딘이 이따금 곁의 다친 나무 아이들을 치유하고, 자신도 조금 치유합니다.',
};
