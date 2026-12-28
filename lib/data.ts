// @ts-nocheck

/* Döner Station – Speisekarte, Allergene, Zonen. Einzige Quelle für Website, Bestellzentrale und Datenbankpreise. */

var PHONE='05271 / 6949020',TEL='+4952716949020';
var eur=function(c){return (c/100).toLocaleString('de-DE',{style:'currency',currency:'EUR'})};
function esc(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;')}
/* ---------- Lebensmittelangaben, 1:1 von der Karte ---------- */
var LEGA=[['A1','Weizen'],['A2','Gerste'],['C','Eier'],['D','Fisch'],['F','Soja'],['G','Milch inkl. Laktose'],['I','Sellerie'],['J','Senf'],['K','Sesam'],['L','Sulfite (>10 mg/kg oder l)']];
var LEGZ=[['1','mit Farbstoff'],['2','mit Konservierungsstoff'],['3','mit Antioxidationsmittel'],['4','mit Geschmacksverstärker'],['5','geschwefelt'],['6','geschwärzt'],['7','mit Phosphat'],['8','mit Süßungsmittel(n)'],['9','enthält eine Phenylalaninquelle'],['10','koffeinhaltig']];
var MA={},MZ={};LEGA.forEach(function(x){MA[x[0]]=x[1]});LEGZ.forEach(function(x){MZ[x[0]]=x[1]});
function expand(codes){
  var a=[],z=[],seen={},parts=String(codes).split('·');
  (parts[0].match(/\b(A1|A2|C|D|F|G|I|J|K|L)\b/g)||[]).forEach(function(c){if(!seen[c]){seen[c]=1;a.push(c+' '+MA[c])}});
  if(parts[1])(parts[1].match(/\d+/g)||[]).forEach(function(n){if(!seen['z'+n]){seen['z'+n]=1;z.push(n+' '+MZ[n])}});
  return {a:a,z:z};
}
function codeTxt(c){return c==='*'?'Allergene auf Anfrage':String(c).replace(/^·\s*/,'')}
function codesHTML(c){if(!c)return '';return '<span class="codes">'+esc(codeTxt(c))+'</span>'}

/* ---------- Soßen, Dressings (gezeichnete Schalen) ---------- */
var SAUCES=[{label:'Cocktail',codes:'C, J · 2, 3, 4',c1:'#f3b08c',c2:'#e48a63'},{label:'Tzatziki',codes:'G',c1:'#f4f2ea',c2:'#dedbd0',fl:'#6f9a4e'},{label:'BBQ',codes:'J · 1',c1:'#7a2e17',c2:'#4e1a0c'},{label:'Scharf',codes:'C · 2, 3',c1:'#d8432a',c2:'#a92515',fl:'#7a1a0c'},{label:'Chili-Cheese',codes:'C, G · 1, 2, 3',c1:'#f3bd47',c2:'#dd9a24',fl:'#c2381c'},{label:'Green Garlic',desc:'Cremige Knoblauchsoße mit Petersilie und feinen Kräutern.',codes:'A1, C, F, I, J · kann G enthalten',c1:'#eef0dc',c2:'#d3dab2',fl:'#4f8a3a'},{label:'Ketchup',codes:'*',c1:'#d8432a',c2:'#a3200f'},{label:'Mayonnaise',codes:'C, J · 3',c1:'#fbf3d6',c2:'#e8d7a2'}];
var DRESS=[{label:'Balsamico',codes:'L',c1:'#4a2a17',c2:'#2a160b',oil:1},{label:'Kräuter',codes:'J',c1:'#ece7cf',c2:'#d6d0b4',fl:'#5e8f3e'},{label:'Joghurt',codes:'C, G',c1:'#f7f5ee',c2:'#e3e0d5'}];
var VIS={};SAUCES.concat(DRESS).forEach(function(s){VIS[s.label]=s});
function bowl(s,id){
  var g='g'+id;
  var fl='';
  if(s.fl){[[22,17],[30,20],[38,16],[44,21],[27,23],[35,14]].forEach(function(p){fl+='<circle cx="'+p[0]+'" cy="'+p[1]+'" r="1.3" fill="'+s.fl+'"/>'})}
  if(s.oil){fl+='<ellipse cx="38" cy="19" rx="5" ry="1.8" fill="#c9a43a" opacity=".55"/><ellipse cx="25" cy="21" rx="3" ry="1.2" fill="#c9a43a" opacity=".45"/>'}
  return '<svg viewBox="0 0 64 40" aria-hidden="true"><defs><radialGradient id="'+g+'" cx=".4" cy=".35" r=".8"><stop offset="0" stop-color="'+s.c1+'"/><stop offset="1" stop-color="'+s.c2+'"/></radialGradient></defs>'+
    '<ellipse cx="32" cy="35" rx="22" ry="3.5" fill="#000" opacity=".45"/>'+
    '<path d="M3 18 C5 33 18 37 32 37 C46 37 59 33 61 18 Z" fill="#e9e5dc"/>'+
    '<path d="M3 18 C5 33 18 37 32 37 C46 37 59 33 61 18 Z" fill="url(#shade'+id+')"/>'+
    '<defs><linearGradient id="shade'+id+'" x1="0" x2="1"><stop offset="0" stop-color="#000" stop-opacity=".18"/><stop offset=".45" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".28"/></linearGradient></defs>'+
    '<ellipse cx="32" cy="18" rx="29" ry="10" fill="#f6f3ec"/>'+
    '<ellipse cx="32" cy="18.6" rx="24.5" ry="7.6" fill="url(#'+g+')"/>'+fl+
    '<ellipse cx="24" cy="16" rx="7" ry="1.8" fill="#fff" opacity=".28"/></svg>';
}
var bowlN=0;

/* ---------- Produkte ---------- */
function opts(list){return list.map(function(o){return {label:o.label,price:0,codes:o.codes,desc:o.desc,vis:'bowl'}})}
function sauceG(def){return {id:'sauce',label:'Soße',type:'multi',def:def||[],options:function(){return opts(SAUCES)}}}
function dressG(){return {id:'dress',label:'Dressing',type:'multi',def:[],options:function(){return opts(DRESS)}}}
function sd(def){return [sauceG(def),dressG()]}
var MITKD={id:'mit',label:'Nach deinem Geschmack',type:'multi',def:[],options:function(){return [{label:'Mit Edamerkäse',price:100,codes:'G'},{label:'Mit Hirtenkäse',price:100,codes:'G'},{label:'Mit Jalapeños',price:100,codes:'· 2'},{label:'Mit Peperoni',price:100,codes:'L · 5'},{label:'Mit Mais',price:100,codes:'*'},{label:'Mit Oliven',price:100,codes:'· 6'}]}};
var JALA={id:'extra',label:'Extra',type:'multi',def:[],options:function(){return [{label:'Jalapeños',price:0,codes:'2'}]}};
var EXTRAF={id:'extra',label:'Extra',type:'multi',def:[],options:function(){return [{label:'Extra Fleisch',price:200,codes:'A1, F, G, I, J · 4, 7'}]}};
var BREADS=[{label:'Burak Original',price:0,codes:'A1, C, G',pic:'img/brot-original.webp',vid:'img/v-brot-original.mp4',vposter:'img/v-brot-original.webp',photo:1,pdesc:'Unser hausgemachtes Original-Fladenbrot – goldbraun gebacken, außen knusprig und innen luftig.'},{label:'Burak Cheesy',price:0,codes:'A1, C, G',pic:'img/brot-cheesy.webp',vid:'img/v-kaesebrot.mp4',vposter:'img/v-kaesebrot.webp',photo:1,pos:'35% 60%',pdesc:'Hausgemachtes Fladenbrot mit Tomatensoße und Käse überbacken.'}];
var BREADNOTE='Burak Cheesy ist nur begrenzt verfügbar. Ist es ausverkauft, verwenden wir automatisch Burak Original.';
function breadG(show){return {id:'brot',label:'Brot',type:'single',def:'Burak Original',show:show,note:BREADNOTE,options:function(){return BREADS}}}
function pieces(){return {id:'menge',label:'Menge',type:'single',def:'6 Stück',absolute:true,options:function(){return [{label:'6 Stück',price:800},{label:'9 Stück',price:1100}]}}}
function artG(){return {id:'art',label:'Zubereitung',type:'single',def:'Tasche',options:function(){return [{label:'Tasche',price:0},{label:'Dürüm',price:0}]}}}
function beilageG(){return {id:'beil',label:'Beilage',type:'single',def:'Pommes',options:function(){return [{label:'Pommes',price:0},{label:'Gemischter Salat',price:0}]}}}
var LAUNCH='2026-01-01';

var SECTIONS=[
 {id:'klassik',nav:'Klassik Kebab',title:'Klassik Kebab',note:'Kebab im hausgemachten Brot von S bis XL.'},
 {id:'signature',nav:'Signature Kebab',title:'International Signature Kebab',sig:true,note:'Acht internationale Kebab-Kreationen mit Hähnchenfleisch vom Drehspieß im hausgemachten Brot.'},
 {id:'lahmacun',nav:'Lahmacun',title:'Lahmacun',note:'Hausgemachte türkische Teigspezialität mit würzigem Hackfleischbelag, gemischtem Salat und Soße nach Wahl.'},
 {id:'streetfood',nav:'Dürüm & Wraps',title:'Dürüm & Wraps',note:'Taschen und Wraps im hausgemachten Teig. Anatolia Çiğ Köfte Wrap in der Tortilla.'},
 {id:'bowls',nav:'Bowl Collection',title:'Bowl Collection'},
 {id:'burger',nav:'Burger',title:'Burger',note:'Brioche-Brötchen, gemischter Salat und Soße nach Wahl. Je 7,00 €.'},
 {id:'teller',nav:'Teller & Boxen',title:'Teller & Boxen',note:'Alle mit Soße nach Wahl.'},
 {id:'calzone',nav:'Mini-Calzone',title:'Mini-Calzone',note:'Hausgemachte, frisch gebackene Teigtasche mit Tomatensoße und Edamer (Pizzakäse). Zusätzliche Füllungen je +1,00 €.'},
 {id:'fingerfood',nav:'Fingerfood',title:'Crispy Fingerfood',note:'Jeweils mit Pommes und Soße nach Wahl. 6 Stück 8,00 € · 9 Stück 11,00 €.'},
 {id:'beilagen',nav:'Beilagen',title:'Beilagen & Snacks',note:'Je 3,00 €. Extras zu den Beilagen je +0,50 €.'},
 {id:'getraenke',nav:'Getränke',title:'Getränke',note:'Fritz-Kola: Erhöhter Koffeingehalt (25 mg/100 ml). Für Kinder und schwangere oder stillende Frauen nicht empfohlen.'}
];

export interface SeedGroup {
  id: string;
  label: string;
  type: 'single' | 'multi';
  def?: string | string[];
  note?: string;
  absolute?: boolean;
  options: () => { label: string; price: number; codes?: string; desc?: string }[];
}
export interface SeedProduct {
  id: string;
  sec: string;
  name: string;
  desc?: string;
  codes?: string;
  base: number;
  from?: number;
  dep?: number;
  img?: string;
  tag?: string;
  launch?: string;
  groups: SeedGroup[];
}
var PRODUCTS: SeedProduct[]=[];
function P(o){o.n=PRODUCTS.length+1;o.groups=o.groups||[];PRODUCTS.push(o)}

P({id:'kebab',sec:'klassik',name:'Klassik Kebab',desc:'Hähnchenfleisch vom Drehspieß, gemischter Salat und Soße nach Wahl.',codes:'A1, C, F, G, I, J · 4, 7',base:0,from:600,
  ladder:[['S',600],['M',800],['L',1000],['XL',1250]],groups:[
  {id:'size',label:'Größe',type:'single',def:'M – Classic',absolute:true,options:function(){return [{label:'S – Small',price:600},{label:'M – Classic',price:800},{label:'L – Large',price:1000},{label:'XL – Extra Fleisch',price:1250}]}},
  breadG()
].concat(sd(),[MITKD])});
P({id:'duerum',sec:'streetfood',name:'Klassik Dürüm',desc:'Hähnchenfleisch vom Drehspieß, gemischter Salat und Soße nach Wahl.',codes:'A1, C, F, G, I, J · 4, 7',base:0,from:800,
  ladder:[['M',800],['L',1000],['XL',1250]],groups:[
  {id:'size',label:'Größe',type:'single',def:'M – Classic',absolute:true,options:function(){return [{label:'M – Classic',price:800},{label:'L – Large',price:1000},{label:'XL – Extra Fleisch',price:1250}]}}
].concat(sd(),[MITKD])});

var SIGCODE={chicago:'CHI',istanbul:'IST',amsterdam:'AMS',athen:'ATH',london:'LON',bruessel:'BRU',manhattan:'NYC',stockholm:'STO'};
/* Signature: nur eine Größe (bisher M), ein Preis je Kreation */
function sig(id,name,desc,codes,price,def){P({id:id,sec:'signature',city:SIGCODE[id],name:name,desc:desc,codes:codes,base:price,groups:id==='amsterdam'?[breadG()]:[breadG(),sauceG(def),dressG()]})}
sig('chicago','Chicago','Mit knusprigen Zwiebelringen, gemischtem Salat und BBQ-Soße oder Soße nach Wahl.','A1, C, F, G, I, J · 1, 4, 7',1000,['BBQ']);
sig('istanbul','Istanbul','Mit Röstzwiebeln, Edamer (Pizzakäse), gemischtem Salat und Cocktailsoße oder Soße nach Wahl.','A1, C, F, G, I, J · 2, 3, 4, 7',900,['Cocktail']);
sig('amsterdam','Amsterdam','Mit gemischtem Salat und cremiger Sauce Hollandaise.','A1, C, F, G, I, J · 4, 7',900);
sig('athen','Athen','Mit Hirtenkäse, Peperoni, gemischtem Salat und hausgemachtem Tzatziki oder Soße nach Wahl.','A1, C, F, G, I, J, L · 1, 2, 3, 4, 5, 7',1000,['Tzatziki']);
sig('london','London','Mit Pommes, Cheddar, gemischtem Salat und Chili-Cheese-Soße oder Soße nach Wahl.','A1, C, F, G, I, J · 1, 2, 3, 4, 7',1000,['Chili-Cheese']);
sig('bruessel','Brüssel','Mit Pommes, gemischtem Salat und Soße nach Wahl.','A1, C, F, G, I, J · 4, 7',850);
sig('manhattan','Manhattan','Mit einem knusprigen Crispy Chicken Patty, gemischtem Salat und Soße nach Wahl.','A1, A2, C, F, G, I, J · 4, 7',1000);
sig('stockholm','Stockholm','Mit Kartoffelrösti, Edamer (Pizzakäse), Röstzwiebeln, gemischtem Salat und Soße nach Wahl.','A1, C, F, G, I, J · 4, 7',1000);

P({id:'lahmacun',sec:'lahmacun',name:'Lahmacun',hidePrice:1,desc:'Hausgemachte türkische Teigspezialität mit würzigem Hackfleischbelag, gemischtem Salat und Soße nach Wahl.',codes:'A1, C, G · 2',base:0,from:900,img:'img/p-lahmacun.webp',groups:[{id:'fleisch',label:'Hähnchenfleisch',type:'single',def:'Ohne zusätzliches Hähnchenfleisch',absolute:true,options:function(){return [{label:'Ohne zusätzliches Hähnchenfleisch',price:900},{label:'Mit Hähnchenfleisch vom Drehspieß',price:1000,codes:'A1, F, G, I, J · 4, 7'}]}}].concat(sd())});

P({id:'cigkoefte',sec:'streetfood',name:'Anatolia Çiğ Köfte Wrap',tag:'Vegan',desc:'Würzige türkische Bulgurspezialität mit gemischtem Salat, einem Schuss Zitronensaft und Granatapfelsoße.',codes:'A1 · 1, 2',base:550,img:'img/p-cigkoefte.webp'});
P({id:'veggie',sec:'streetfood',name:'Veggie Tasche / Dürüm',tag:'V',desc:'Gemischter Salat und Soße nach Wahl.',codes:'A1, C, G',base:700,img:'img/p-veggie.webp',groups:[artG()].concat(sd())});
P({id:'falafel',sec:'streetfood',name:'Falafel Tasche / Dürüm',tag:'V',desc:'Knusprige Falafel, gemischter Salat und Soße nach Wahl.',codes:'A1, C, G, K',base:700,img:'img/p-falafel.webp',groups:[artG()].concat(sd())});
P({id:'crunch',sec:'streetfood',name:'Chicken Crunch Wrap',desc:'Knusprige Buttermilk Chicken Fingers, gemischter Salat, Röstzwiebeln und Soße nach Wahl. Auf Wunsch mit Jalapeños (2).',codes:'A1, C, G',base:800,img:'img/p-crunch.webp',groups:sd().concat([JALA])});
P({id:'milano-wrap',sec:'streetfood',name:'Milano Crunch Wrap',desc:'Knusprige Mozzarella-Sticks, Röstzwiebeln und gemischter Salat. Mit Soße nach Wahl.',codes:'A1, C, G',base:800,img:'img/p-milano-wrap.webp',groups:sd()});

P({id:'american-bowl',sec:'bowls',name:'Samsun Bowl',desc:'Hähnchenfleisch vom Drehspieß, gemischter Salat, knusprige Zwiebelringe, Cheddar, Mais und würzige BBQ-Soße.',codes:'A1, F, G, I, J · 1, 4, 7',base:1250,img:'img/p-american-bowl.webp'});
P({id:'oriental-bowl',sec:'bowls',name:'Oriental Kebab Bowl',desc:'Hähnchenfleisch vom Drehspieß, gemischter Salat, Hirtenkäse, grüne und schwarze Oliven, milde Peperoni und hausgemachtes Tzatziki.',codes:'A1, F, G, I, J, L · 1, 2, 3, 4, 5, 6, 7',base:1250,img:'img/p-oriental-bowl.webp'});
P({id:'milano-bowl',sec:'bowls',name:'Milano Crunch Bowl',desc:'Mozzarella-Sticks, gemischter Salat, Mais, Röstzwiebeln. Dressing nach Wahl. Auf Wunsch mit Jalapeños (2).',codes:'A1, G',base:890,img:'img/p-milano-bowl.webp',groups:[dressG(),JALA]});
P({id:'casablanca-bowl',sec:'bowls',name:'Casablanca Bowl',desc:'Buffalo Wings (Barbecue oder Extra Hot), Chicken Nuggets, Buttermilk Chicken Fingers, würzige Potato Wedges, gemischter Salat und Soße nach Wahl.',codes:'A1, A2, G',base:1250,img:'img/p-casablanca-bowl.webp',groups:[{id:'wings',label:'Buffalo Wings',type:'single',def:'Barbecue',options:function(){return [{label:'Barbecue',price:0,codes:'A1'},{label:'Extra Hot',price:0,codes:'A1, A2'}]}}].concat(sd())});

P({id:'crispy-burger',sec:'burger',name:'Crispy Chicken Burger',desc:'Knusprig paniertes Hähnchenfleisch.',codes:'A1, A2, C, G, I',base:700,img:'img/p-crispy-burger.webp',groups:sd()});
P({id:'kebab-burger',sec:'burger',name:'Chicken Kebab Burger',desc:'Hähnchenfleisch vom Drehspieß.',codes:'A1, C, F, G, I, J · 4, 7',base:700,img:'img/p-kebab-burger.webp',groups:sd()});
P({id:'falafel-burger',sec:'burger',name:'Falafel Burger',desc:'Knusprige Falafel.',codes:'A1, C, G, K',base:700,img:'img/p-falafel-burger.webp',groups:sd()});
P({id:'nugget-burger',sec:'burger',name:'Nugget Burger',desc:'Knusprige Chicken Nuggets.',codes:'A1, A2, C, G',base:700,img:'img/p-nugget-burger.webp',groups:sd()});

P({id:'teller',sec:'teller',name:'Kebab Teller',desc:'Hähnchenfleisch vom Drehspieß mit Pommes und gemischtem Salat.',codes:'A1, F, G, I, J · 4, 7',base:1500,img:'img/p-teller.webp',groups:sd()});
P({id:'falafel-box',sec:'teller',name:'Falafel Box',desc:'Knusprige Falafel mit Pommes oder gemischtem Salat.',codes:'K',base:700,img:'img/p-falafel-box.webp',groups:[beilageG()].concat(sd())});
P({id:'kebab-box',sec:'teller',name:'Kebab Box',desc:'Hähnchenfleisch vom Drehspieß mit Pommes oder gemischtem Salat. M Classic 8,00 € · L Mehr Fleisch 10,00 € · XL Extra Fleisch 15,00 €.',codes:'A1, F, G, I, J · 4, 7',base:0,from:800,img:'img/p-kebab-box.webp',groups:[{id:'size',label:'Größe',type:'single',def:'M – Classic',absolute:true,options:function(){return [{label:'M – Classic',price:800},{label:'L – Mehr Fleisch',price:1000},{label:'XL – Extra Fleisch',price:1500}]}},beilageG()].concat(sd())});

var FILL={id:'fill',label:'Nach deinem Geschmack',type:'multi',def:[],options:function(){return [{label:'Mit zusätzlichem Käse',price:100,codes:'G'},{label:'Mit Champignons',price:100,codes:'3'},{label:'Mit Thunfisch',price:100,codes:'D'},{label:'Mit Hähnchen-Drehspießfleisch',price:100,codes:'A1, F, G, I, J · 4, 7'}]}};
P({id:'calzone',sec:'calzone',name:'Mini-Calzone',desc:'Hausgemachte, frisch gebackene Teigtasche mit Tomatensoße und Edamer (Pizzakäse).',codes:'A1, C, G',base:700,img:'img/p-calzone.webp',groups:[FILL]});
P({id:'calzone-gross',sec:'calzone',name:'Mini-Calzone Groß',desc:'Hausgemachte, frisch gebackene Teigtasche mit Tomatensoße und Edamer (Pizzakäse).',codes:'A1, C, G',base:1050,img:'img/p-calzone.webp',groups:[FILL]});

P({id:'wings',sec:'fingerfood',name:'Buffalo Wings',desc:'Barbecue oder Extra Hot. Mit Pommes und Soße nach Wahl.',codes:'Barbecue: A1 / Extra Hot: A1, A2',base:0,from:800,img:'img/p-wings.webp',groups:[pieces(),{id:'sorte',label:'Sorte',type:'single',def:'Barbecue',options:function(){return [{label:'Barbecue',price:0,codes:'A1'},{label:'Extra Hot',price:0,codes:'A1, A2'}]}}].concat(sd())});
P({id:'nuggets',sec:'fingerfood',name:'Chicken Nuggets',desc:'Mit Pommes und Soße nach Wahl.',codes:'A1, A2',base:0,from:800,img:'img/p-nuggets.webp',groups:[pieces()].concat(sd())});

var BEX={id:'bex',label:'Extras zu den Beilagen',type:'multi',def:[],options:function(){return [{label:'Ketchup',price:50,codes:'*'},{label:'Mayonnaise',price:50,codes:'C, J · 3'},{label:'Rot-Weiß',price:50,codes:'C, J · 3'}]}};
P({id:'pommes',sec:'beilagen',name:'Pommes',desc:'Goldbraun und knusprig.',codes:'ohne Allergene',base:300,groups:[BEX]});
P({id:'wedges',sec:'beilagen',name:'Potato Wedges',desc:'Würzige, knusprige Kartoffelecken.',codes:'A1',base:300,groups:[BEX]});
P({id:'cc-nuggets',sec:'beilagen',name:'Chili-Cheese-Nuggets',desc:'6 knusprige Käse-Nuggets mit Chili.',codes:'A1, G · 1',base:300,groups:[BEX]});
[['Fritz-Kola Original','1, 10','0,33 l · Glas (Mehrweg) · zzgl. 0,08 € Pfand'],['Fritz-Kola zuckerfrei','1, 8, 9, 10','0,33 l · Glas (Mehrweg) · zzgl. 0,08 € Pfand'],['Ayran','G','0,25 l'],['Vio Still','ohne Allergene','0,5 l · PET (Einweg) · zzgl. 0,25 € Pfand'],['Uludağ Original','2','0,33 l · Dose (Einweg) · zzgl. 0,25 € Pfand'],['Uludağ Orange','1, 2, 3','0,33 l · Dose (Einweg) · zzgl. 0,25 € Pfand'],['fritz-spritz Bio-Apfelschorle','ohne Allergene','0,33 l · Glas (Mehrweg) · zzgl. 0,08 € Pfand']].forEach(function(d,i){
  P({id:'drink'+i,sec:'getraenke',name:d[0],desc:d[2],codes:d[1].indexOf('*')>-1?'*':(/^\d/.test(d[1])?'· '+d[1]:d[1]),base:d[2].indexOf('Glas')>-1?242:(d[2].indexOf('Pfand')>-1?225:250),dep:d[2].indexOf('Glas')>-1?8:(d[2].indexOf('Pfand')>-1?25:0)});
});
/* ---------- Zutaten abwählen ---------- */
var SALAT=['Eisbergsalat','Tomaten','Gurken','Weißkraut','Rotkohl','Zwiebeln'];
var ZUTATEN={
  kebab:[],duerum:[],chicago:['Zwiebelringe'],istanbul:['Röstzwiebeln','Edamer'],amsterdam:[],athen:['Hirtenkäse','Peperoni'],
  london:['Pommes','Cheddar'],bruessel:['Pommes'],manhattan:[],stockholm:['Kartoffelrösti','Edamer','Röstzwiebeln'],
  lahmacun:[],'lahmacun-huhn':[],cigkoefte:['Zitronensaft','Granatapfelsoße'],veggie:[],falafel:[],
  crunch:['Röstzwiebeln'],'milano-wrap':['Röstzwiebeln'],
  'american-bowl':['Zwiebelringe','Cheddar','Mais','BBQ-Soße'],'oriental-bowl':['Hirtenkäse','Oliven','Peperoni','Tzatziki'],
  'milano-bowl':['Mais','Röstzwiebeln'],'casablanca-bowl':[],teller:[],
  'crispy-burger':[],'kebab-burger':[],'falafel-burger':[],'nugget-burger':[]
};
var OHNE='OHNE ';
function ohneG(list){var o=list.map(function(z){return {label:OHNE+z,name:z,price:0}});return {id:'ohne',label:'Zutaten',type:'multi',ohne:true,def:[],options:function(){return o}}}
PRODUCTS.forEach(function(p){var z=ZUTATEN[p.id];if(z)p.groups.push(ohneG(SALAT.concat(z)))});
var PROD={};PRODUCTS.forEach(function(p){PROD[p.id]=p});
function codeShown(c){return c.indexOf('· ')===0?c.slice(2):c}

/* ---------- Zonen, Zeiten ---------- */
var ZONES=[
 {id:1,places:['Höxter Kernstadt'],plz:['37671'],min:2500,fee:300,col:'#f3cf6a'},
 {id:2,places:['Godelheim','Brenkhausen','Lütmarsen','Boffzen'],plz:['37671','37691'],min:3000,fee:400,col:'#e5b54c'}
];
/* Vorerst nur Zone 1 und 2. Zone 3 und 4 wieder einschalten: off:true entfernen. */
ZONES=ZONES.filter(function(z){return !z.off});
var PLZOF: Record<string, string> = {
  'Höxter Kernstadt': '37671', Godelheim: '37671', Brenkhausen: '37671', Lütmarsen: '37671', Boffzen: '37691',
};
var PLACE={};ZONES.forEach(function(z){z.places.forEach(function(p){PLACE[p]=z})});
function berlin(){
  var o={};
  try{
    new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date()).forEach(function(p){o[p.type]=p.value});
    return {date:o.year+'-'+o.month+'-'+o.day,wd:o.weekday,min:(+o.hour)*60+(+o.minute)};
  }catch(e){var d=new Date();return {date:d.toISOString().slice(0,10),wd:['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][d.getDay()],min:d.getHours()*60+d.getMinutes()}}
}

/* ---------- Auswahl-Logik ---------- */
function normalize(p,sel){
  p.groups.forEach(function(g){
    if(g.show&&!g.show(sel)){sel[g.id]=[];return}
    var labels=g.options(sel).map(function(o){return o.label});
    var c=(sel[g.id]||[]).filter(function(l){return labels.indexOf(l)>-1});
    if(g.type==='single'&&g.required!==false&&c.length===0&&labels.length)c=[labels.find(function(label){return [].concat(g.def||[]).includes(label)})||labels[0]];
    sel[g.id]=c;
  });
  return sel;
}
function initialSel(p){var sel={};p.groups.forEach(function(g){sel[g.id]=g.def==null?[]:[].concat(g.def)});return normalize(p,sel)}
function chosen(p,sel){
  var out=[];
  p.groups.forEach(function(g){if(g.show&&!g.show(sel))return;g.options(sel).forEach(function(o){if((sel[g.id]||[]).indexOf(o.label)>-1)out.push(o)})});
  return out;
}
function unitPrice(p,sel){
  var base=p.base, extra=0;
  p.groups.forEach(function(g){
    if(g.show&&!g.show(sel))return;
    g.options(sel).forEach(function(o){
      if(!(sel[g.id]||[]).includes(o.label))return;
      if(g.absolute)base=o.price;else extra+=o.price;
    });
  });
  return base+extra;
}
function summary(p,sel){
  var out=[];
  p.groups.forEach(function(g){if(g.show&&!g.show(sel))return;var v=sel[g.id]||[];if(v.length)out.push(v.join(', '))});
  return out.join(' · ');
}
function priceLabel(p){return p.from?'ab '+eur(p.from):eur(p.base)}



export { PHONE, TEL, eur, esc, LEGA, LEGZ, MA, MZ, expand, codeTxt, codesHTML, SAUCES, DRESS, VIS, bowl, opts, sauceG, dressG, sd, MITKD, JALA, EXTRAF, BREADS, BREADNOTE, breadG, pieces, artG, beilageG, LAUNCH, SECTIONS, PRODUCTS, PROD, codeShown, ZONES, PLACE, berlin, normalize, initialSel, chosen, unitPrice, summary, priceLabel, P, SIGCODE, FILL, BEX, SALAT, ZUTATEN, OHNE, ohneG, PLZOF };
