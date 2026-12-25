# Sorts today's Japanese municipalities into the old provinces (kuni), for the Warring States map in History mode.
# A few big provinces are split into the districts that different clans held.
#
#   npm pack jpn-atlas@1.0.2 && tar xf jpn-atlas-1.0.2.tgz      (Global Map Japan, Geospatial Information Authority of Japan)
#   python3 scripts/build-clans.py package/build/polbnda_jpn.dbf prov.csv
#   npx mapshaper@0.6.102 package/build/polbnda_jpn.shp -each 'fid=this.id' -join prov.csv keys=fid,fid -filter '!!prov' \
#     -dissolve prov -simplify 5% keep-shapes -filter-islands min-area=40km2 -clean -rename-layers provinces \
#     -o quantization=20000 format=topojson client/public/history/japan-clans.json
#
# Who held which province in which year is in client/src/history/sengoku.js.
import struct,sys
b=open(sys.argv[1],'rb').read()
n,h,l=struct.unpack('<IHH',b[4:12]);F=[];i=32
while b[i]!=13: F.append((b[i:i+11].split(b'\0')[0].decode(),b[i+16]));i+=32
one={'Gunma':'Kozuke','Tochigi':'Shimotsuke','Saitama':'Musashi','Tokyo':'Musashi','Niigata':'Echigo','Toyama':'Etchu','Yamanashi':'Kai','Nagano':'Shinano','Nara':'Yamato','Wakayama':'Kii','Tokushima':'Awa','Kagawa':'Sanuki','Ehime':'Iyo','Kochi':'Tosa','Saga':'Hizen','Nagasaki':'Hizen','Kumamoto':'Higo','Miyazaki':'Hyuga','Aomori':'Nanbu'}
S=lambda s:set(x.strip() for x in s.split(','))
rule={
'Shiga':[('North Omi',S('Nagahama,Maibara,Takashima,Hikone')),('Omi',None)],
'Niigata':[('Sado',S('Sado'))],
'Tokyo':[(None,S('Oshima,Toshima Mura,Niijima,Kozushima,Miyake,Mikurajima,Hachijo,Aogashima,Ogasawara'))],
'Nagasaki':[('Tsushima',S('Tsushima')),('Iki',S('Iki'))],
'Iwate':[('Kasai',S('Ichinoseki,Oshu,Hiraizumi,Kanegasaki,Rikuzentakata,Ofunato,Sumita,Kitakami')),('Nanbu',None)],
'Miyagi':[('Kasai',S('Ishinomaki,Kesennuma,Tome,Kurihara,Higashimatsushima,Osaki,Shikama,Kami,Wakuya,Misato,Onagawa,Minamisanriku')),('Date',None)],
'Akita':[('Nanbu',S('Kazuno,Kosaka')),('Akita',None)],
'Yamagata':[('Date',S('Yonezawa,Nagai,Nan-yo,Takahata,Kawanishi,Oguni,Shirataka,Iide')),('Shonai',S('Tsuruoka,Sakata,Mikawa,Shonai,Yuza')),('Mogami',None)],
'Fukushima':[('Date',S('Fukushima,Date,Koori,Kunimi,Kawamata')),('Aizu',S('Aizuwakamatsu,Kitakata,Shimogo,Hinoemata,Tadami,Minamiaizu,Kitashiobara,Nishiaizu,Bandai,Inawashiro,Aizubange,Yugawa,Yanaizu,Mishima,Kaneyama,Showa,Aizumisato')),('Iwaki',S('Iwaki,Soma,Minamisoma,Hirono,Naraha,Tomioka,Kawauchi,Okuma,Futaba,Namie,Katsurao,Shinchi,Iitate')),('Sendo',None)],
'Ibaraki':[('Shimosa',S('Koga,Yuki,Joso,Bando,Goka,Sakai,Yachiyo,Moriya,Toride,Tone')),('Hitachi',None)],
'Chiba':[('Awa (Chiba)',S('Tateyama,Kamogawa,Minamiboso,Kyonan')),('Kazusa',S('Kisarazu,Mobara,Togane,Katsuura,Ichihara,Kimitsu,Futtsu,Sodegaura,Sanmu,Isumi,Oamishirasato,Kujukuri,Ichinomiya,Mutsuzawa,Chosei,Shirako,Nagara,Chonan,Otaki,Onjuku,Yokoshibahikari')),('Shimosa',None)],
'Kanagawa':[('Musashi',S('Yokohama,Kawasaki')),('Sagami',None)],
'Ishikawa':[('Kaga',S('Kanazawa,Komatsu,Kaga,Kahoku,Hakusan,Nomi,Kawakita,Nonoichi,Tsubata,Uchinada')),('Noto',None)],
'Fukui':[('Wakasa',S('Obama,Mihama,Takahama,Oi,Wakasa')),('Echizen',None)],
'Gifu':[('Hida',S('Takayama,Hida,Gero,Shirakawa Mura')),('Mino',None)],
'Shizuoka':[('Izu',S('Atami,Mishima,Ito,Shimoda,Izu,Izunokuni,Higashiizu,Kawazu,Minamiizu,Matsuzaki,Nishiizu,Kannami')),('Suruga',S('Shizuoka,Numazu,Fujinomiya,Fuji,Yaizu,Fujieda,Gotenba,Susono,Shimizu,Nagaizumi,Oyama')),('Totomi',None)],
'Aichi':[('Mikawa',S('Toyohashi,Okazaki,Toyokawa,Hekinan,Kariya,Toyota,Anjo,Nishio,Gamagori,Shinshiro,Chiryu,Takahama,Tahara,Miyoshi,Kota,Shitara,Toei,Toyone')),('Owari',None)],
'Mie':[('Iga',S('Iga,Nabari')),('Shima',S('Toba,Shima')),('Kii',S('Owase,Kumano,Kihoku,Mihama,Kiho')),('Ise',None)],
'Kyoto':[('Tango',S('Maizuru,Miyazu,Kyotango,Ine,Yosano')),('Tanba',S('Fukuchiyama,Ayabe,Kameoka,Nantan,Kyotanba')),('Yamashiro',None)],
'Osaka':[('Settsu',S('Osaka,Toyonaka,Ikeda,Suita,Takatsuki,Ibaraki,Minoo,Settsu,Shimamoto,Toyono,Nose')),('Izumi',S('Sakai,Kishiwada,Izumiotsu,Kaizuka,Izumisano,Izumi,Takaishi,Sennan,Hannan,Tadaoka,Kumatori,Tajiri,Misaki')),('Kawachi',None)],
'Hyogo':[('Settsu',S('Kobe,Amagasaki,Nishinomiya,Ashiya,Itami,Takarazuka,Kawanishi,Sanda,Inagawa')),('Awaji',S('Sumoto,Minamiawaji,Awaji')),('Tanba',S('Sasayama,Tanba')),('Tajima',S('Toyooka,Yabu,Asago,Kami,Shin-onsen')),('Harima',None)],
'Tottori':[('Inaba',S('Tottori,Iwami,Wakasa,Chizu,Yazu')),('Hoki',None)],
'Shimane':[('Oki',S('Ama,Nishinoshima,Chibu,Okinoshima')),('Iwami',S('Hamada,Masuda,Oda,Gotsu,Kawamoto,Misato,Onan,Tsuwano,Yoshika')),('Izumo',None)],
'Okayama':[('Mimasaka',S('Tsuyama,Maniwa,Mimasaka,Shinjo,Kagamino,Shoo,Nagi,Nishiawakura,Kumenan,Misaki')),('Bizen',S('Okayama,Tamano,Bizen,Setouchi,Akaiwa,Wake')),('Bitchu',None)],
'Hiroshima':[('Bingo',S('Mihara,Onomichi,Fukuyama,Fuchu Shi,Miyoshi,Shobara,Sera,Jinsekikogen')),('Aki',None)],
'Yamaguchi':[('Nagato',S('Shimonoseki,Ube,Hagi,Nagato,Mine,San-yo-onoda,Abu')),('Suo',None)],
'Fukuoka':[('Buzen',S('Kitakyushu,Tagawa,Yukuhashi,Buzen,Kawara,Soeda,Itoda,Kawasaki,Oto,Akamura,Fukuchi,Kanda,Miyako,Yoshitomi,Koge,Chikujo')),('Chikugo',S('Omuta,Kurume,Yanagawa,Yame,Chikugo,Okawa,Ogori,Ukiha,Miyama,Tachiarai,Oki,Hirokawa')),('Chikuzen',None)],
'Oita':[('Buzen',S('Nakatsu,Usa')),('Bungo',None)],
'Kagoshima':[(None,S('Amami,Yamato,Uken,Setouchi,Tatsugo,Kikai,Tokunoshima,Amagi,Isen,Wadomari,China,Yoron,Mishima,Toshima')),('Osumi',S('Kanoya,Tarumizu,Soo,Kirishima,Shibushi,Aira,Isa,Yusui,Osaki,Higashikushira,Kinko,Minamiosumi,Kimotsuki,Nishinoomote,Nakatane,Minamitane,Yakushima')),('Satsuma',None)],
}
seen={k:set() for k in rule};out=[]
for k in range(n):
    r=b[h+k*l+1:h+(k+1)*l];o=0;d={}
    for f,w in F: d[f]=r[o:o+w].decode('utf8','replace').strip();o+=w
    pref=d['nam'].split()[0]; full=d['laa']; short=full.rsplit(' ',1)[0]; prov=one.get(pref)
    for p,s in rule.get(pref,[]):
        if s is None or short in s or full in s:
            prov=p
            if s: seen[pref]|={short,full}&s
            break
    out.append(prov or '')
for k,v in rule.items():
    miss=set().union(*[s for _,s in v if s])-seen[k]
    if miss: print('unmatched',k,miss)
open(sys.argv[2],'w').write('fid,prov\n'+'\n'.join(f'{i},"{p}"' for i,p in enumerate(out)))
print(len(set(out))-1,sorted(set(out)))
