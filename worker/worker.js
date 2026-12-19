/**
 * AMAZONA Checkout — Cloudflare Worker (single file, no build step)
 *
 * Turns a cart from the AMAZONA menu site into a Square-hosted checkout link
 * (CreatePaymentLink with a catalogue-linked Order and a PICKUP fulfillment).
 *
 * The browser never sees the Square token. Prices are never taken from the
 * browser: every line is re-read from the Square catalogue before a link is made.
 *
 * Settings (Cloudflare → Worker → Settings → Variables and Secrets)
 *   SQUARE_ACCESS_TOKEN          secret   Sandbox token first. Never in chat or git.
 *   SQUARE_ENV                   text     "sandbox" (default) or "production"
 *   ADMIN_KEY                    secret   any long password; protects /admin/*
 *   SQUARE_LOCATION_ID           text     optional; production = LDBQA6RWNF29Q (Gordon)
 *   ALLOWED_ORIGINS              text     optional, comma separated
 *   SUCCESS_URL                  text     optional, where Square sends the buyer after paying
 *   SQUARE_WEBHOOK_SIGNATURE_KEY secret   optional until webhooks are switched on
 *   WEBHOOK_URL                  text     the exact URL registered in Square for webhooks
 *
 * Routes
 *   GET  /health               who am I talking to (env, location) — no secrets
 *   POST /quote                validate a cart and return Square's prices, no link
 *   POST /checkout             validate + create the Square payment link
 *   POST /webhook              verified Square webhook receiver (logs only for now)
 *   POST /admin/seed-sandbox   sandbox only: copy the test bowl into the Sandbox catalogue
 */

const SQUARE_VERSION_DEFAULT = '2025-01-23';
const DEFAULT_ORIGINS = ['https://amazona-prime.github.io', 'https://menu.amazona.com.au'];
const GORDON = 'LDBQA6RWNF29Q';
const TZ = 'Australia/Sydney';
const OPEN_MIN = 7 * 60;        // 7:00
const LAST_ORDER_MIN = 20 * 60 + 45; // 20:45, 15 min before 21:00 close
const PREP_MINUTES = 10;
const MAX_LINES = 20, MAX_QTY = 20, MAX_MODS = 30;

/* Production catalogue snapshot (1 Dec–19 Dec 2026): the 10 current açaí bowls and their option lists.
   Used only (a) to seed the Sandbox and (b) to translate production IDs to
   Sandbox IDs by name. In production the live catalogue is always the truth. */
const SNAPSHOT = {"items":[{"id":"JGAXHIEPXYUYBNWF4C52OUQX","name":"Amazona Warrior Protein+ (New)","variations":[{"id":"BCCTIYP2SUKFQHL2IAX3CTZZ","name":"Classic","sku":"AMZ-ACA-009-01","cents":1995},{"id":"7GYB3CCULT7GU4UMR33LIM7M","name":"Power","sku":"AMZ-ACA-009-02","cents":2195},{"id":"XYD4JGYHFUZKKHHT4A4PXYPD","name":"Ultimate","sku":"AMZ-ACA-009-03","cents":2395}],"modifierLists":["EGSAFQHLUVNAVDX2FN3OUBLI","IF2Q2SP4DJEMLYG6X7PUKCC5","2N27BAT3CP2L5JWXX6GN4HHL","QSZWEPSDHADOBI2XQHQWD5KG","AIFJUBOEERDVSGTA2G4MLC3N","RKRIW35CQRXV3P6CAR6ZTQKV","TOKHHJ3JVRMU264FCTWKATEV","TAAAW7Z2WDHAP2U7OAV6KUC3","T7KRWAKQZ45N7CUTPDVVAAMM","IASV7N55LYZ2JBQP5IEVAGSQ","JRRR5I6E4OUWGVWFAA7C2N3C","2V5AQAZ3TYORMIM7A5TPIFDX","RCB3XMO2JEB2NWERTCF6BFGE","JMAKXBNOP3775DIYY2WXW7V4"]},{"id":"XQU673NC35J5RNANTHAEUC2S","name":"Amazona's Signature (New)","variations":[{"id":"KOT5FKV5BHHPJ5UYVTVWO7BN","name":"Starter","sku":"AMZ-ACA-011-01","cents":1595},{"id":"HVNCBHJIK5JTGRDBFOBER3E6","name":"Classic","sku":"AMZ-ACA-011-02","cents":1795},{"id":"ZWGID2T6E6C2MWLAKYTPF4AY","name":"Power","sku":"AMZ-ACA-011-03","cents":1995},{"id":"6H56IT7HAKEYAC6IP2ATV7BF","name":"Ultimate","sku":"AMZ-ACA-011-04","cents":2195}],"modifierLists":["EGSAFQHLUVNAVDX2FN3OUBLI","IF2Q2SP4DJEMLYG6X7PUKCC5","2N27BAT3CP2L5JWXX6GN4HHL","QSZWEPSDHADOBI2XQHQWD5KG","AIFJUBOEERDVSGTA2G4MLC3N","RKRIW35CQRXV3P6CAR6ZTQKV","BH6OKJABZ5RQQTHVYGPLSRLN","TAAAW7Z2WDHAP2U7OAV6KUC3","T7KRWAKQZ45N7CUTPDVVAAMM","IASV7N55LYZ2JBQP5IEVAGSQ","JRRR5I6E4OUWGVWFAA7C2N3C","2V5AQAZ3TYORMIM7A5TPIFDX","RCB3XMO2JEB2NWERTCF6BFGE","JMAKXBNOP3775DIYY2WXW7V4"]},{"id":"CI3UASDXOOVXUPJUTHDHCOPS","name":"Biscoff Lover (New)","variations":[{"id":"JX5EW42X42PX7TX4XZP2HXSO","name":"Starter","sku":"AMZ-ACA-013-01","cents":1395},{"id":"5M3FNHWDOGTFGX727V73GKM3","name":"Classic","sku":"AMZ-ACA-013-02","cents":1595},{"id":"AUZX5JDCS56DXADKAU4KBCYT","name":"Power","sku":"AMZ-ACA-013-03","cents":1795},{"id":"QG2KWIVCU433UVWQQVNBTNHF","name":"Ultimate","sku":"AMZ-ACA-013-04","cents":1995}],"modifierLists":["EGSAFQHLUVNAVDX2FN3OUBLI","IF2Q2SP4DJEMLYG6X7PUKCC5","2N27BAT3CP2L5JWXX6GN4HHL","QSZWEPSDHADOBI2XQHQWD5KG","AIFJUBOEERDVSGTA2G4MLC3N","RKRIW35CQRXV3P6CAR6ZTQKV","GD3MU5EH2X3CNC74W5ZKNM7Y","TAAAW7Z2WDHAP2U7OAV6KUC3","T7KRWAKQZ45N7CUTPDVVAAMM","IASV7N55LYZ2JBQP5IEVAGSQ","JRRR5I6E4OUWGVWFAA7C2N3C","2V5AQAZ3TYORMIM7A5TPIFDX","RCB3XMO2JEB2NWERTCF6BFGE","JMAKXBNOP3775DIYY2WXW7V4"]},{"id":"3E3ZF5UFIFKL6XA4IQBRQ67Y","name":"Dubai Chocolate (New)","variations":[{"id":"LJJRJMJJTNLZFPYWAX2LV4GN","name":"Starter","sku":"AMZ-ACA-015-01","cents":1695},{"id":"VIDIBTVDC2ID6BGV27WRHQ7F","name":"Classic","sku":"AMZ-ACA-015-02","cents":1895},{"id":"HRC4EMAZOIQCFNGLQUCN2WPE","name":"Power","sku":"AMZ-ACA-015-03","cents":2095},{"id":"2ADVRJKX3DP24FH3EJSHBFO7","name":"Ultimate","sku":"AMZ-ACA-015-04","cents":2295}],"modifierLists":["EGSAFQHLUVNAVDX2FN3OUBLI","IF2Q2SP4DJEMLYG6X7PUKCC5","2N27BAT3CP2L5JWXX6GN4HHL","QSZWEPSDHADOBI2XQHQWD5KG","AIFJUBOEERDVSGTA2G4MLC3N","RKRIW35CQRXV3P6CAR6ZTQKV","TAAAW7Z2WDHAP2U7OAV6KUC3","T7KRWAKQZ45N7CUTPDVVAAMM","IASV7N55LYZ2JBQP5IEVAGSQ","JRRR5I6E4OUWGVWFAA7C2N3C","2V5AQAZ3TYORMIM7A5TPIFDX","RCB3XMO2JEB2NWERTCF6BFGE","JMAKXBNOP3775DIYY2WXW7V4","AFY4YLKC6L52L3USWPYT6XGS"]},{"id":"QVDIK325PXXQBWL25DGTIQHG","name":"Kinder Bueno Lover (New)","variations":[{"id":"GPQMU4VR7QP2FQ3K7I6JEMFW","name":"Starter","sku":"AMZ-ACA-017-01","cents":1495},{"id":"53GYV53MEDJBGY4BDDNHLK5N","name":"Classic","sku":"AMZ-ACA-017-02","cents":1695},{"id":"4AKIVLQ53EXWVDAQDITG5H3B","name":"Power","sku":"AMZ-ACA-017-03","cents":1895},{"id":"CQFNTT4Q64YQHQOKAOO4DTSK","name":"Ultimate","sku":"AMZ-ACA-017-04","cents":2095}],"modifierLists":["EGSAFQHLUVNAVDX2FN3OUBLI","IF2Q2SP4DJEMLYG6X7PUKCC5","2N27BAT3CP2L5JWXX6GN4HHL","QSZWEPSDHADOBI2XQHQWD5KG","AIFJUBOEERDVSGTA2G4MLC3N","RKRIW35CQRXV3P6CAR6ZTQKV","ACIZZM4NQEWDNFWQZ6SVKKWS","TAAAW7Z2WDHAP2U7OAV6KUC3","T7KRWAKQZ45N7CUTPDVVAAMM","IASV7N55LYZ2JBQP5IEVAGSQ","JRRR5I6E4OUWGVWFAA7C2N3C","2V5AQAZ3TYORMIM7A5TPIFDX","RCB3XMO2JEB2NWERTCF6BFGE","JMAKXBNOP3775DIYY2WXW7V4"]},{"id":"QUOSZFDOKBAIHREVTMRMK7FP","name":"Nutella Lover (New)","variations":[{"id":"OZZLLV2EUJYVRIXASM3ZYM3C","name":"Starter","sku":"AMZ-ACA-018-01","cents":1495},{"id":"GJ6NMZ3ULLAWHXNBG752REUU","name":"Classic","sku":"AMZ-ACA-018-02","cents":1695},{"id":"DGFKN4GUBVIVZUZ6PIQSGXRU","name":"Power","sku":"AMZ-ACA-018-03","cents":1895},{"id":"CIEVGS5LOZV7Z3WUB4ILYHYR","name":"Ultimate","sku":"AMZ-ACA-018-04","cents":2095}],"modifierLists":["EGSAFQHLUVNAVDX2FN3OUBLI","IF2Q2SP4DJEMLYG6X7PUKCC5","2N27BAT3CP2L5JWXX6GN4HHL","QSZWEPSDHADOBI2XQHQWD5KG","AIFJUBOEERDVSGTA2G4MLC3N","RKRIW35CQRXV3P6CAR6ZTQKV","ISATZQ2WDTFDS7RHQ2TVAHR4","TAAAW7Z2WDHAP2U7OAV6KUC3","T7KRWAKQZ45N7CUTPDVVAAMM","IASV7N55LYZ2JBQP5IEVAGSQ","JRRR5I6E4OUWGVWFAA7C2N3C","2V5AQAZ3TYORMIM7A5TPIFDX","RCB3XMO2JEB2NWERTCF6BFGE","JMAKXBNOP3775DIYY2WXW7V4"]},{"id":"F467EMJGPM7UPYD4W6TWB6GF","name":"PB & J (New)","variations":[{"id":"GABNIUW26QVVDBMTP7LGJK5B","name":"Starter","sku":"AMZ-ACA-020-01","cents":1495},{"id":"ORXBLIWRSSB26GOIJHWIPVFE","name":"Classic","sku":"AMZ-ACA-020-02","cents":1695},{"id":"ZY7TQ2PMJ4YZDFY6SACDHB6X","name":"Power","sku":"AMZ-ACA-020-03","cents":1895},{"id":"J4VLOFO5JJMZA6HY76GKKBW7","name":"Ultimate","sku":"AMZ-ACA-020-04","cents":2095}],"modifierLists":["TAAAW7Z2WDHAP2U7OAV6KUC3","T7KRWAKQZ45N7CUTPDVVAAMM","EGSAFQHLUVNAVDX2FN3OUBLI","IASV7N55LYZ2JBQP5IEVAGSQ","JRRR5I6E4OUWGVWFAA7C2N3C","2V5AQAZ3TYORMIM7A5TPIFDX","IF2Q2SP4DJEMLYG6X7PUKCC5","2N27BAT3CP2L5JWXX6GN4HHL","QSZWEPSDHADOBI2XQHQWD5KG","AIFJUBOEERDVSGTA2G4MLC3N","RKRIW35CQRXV3P6CAR6ZTQKV","RCB3XMO2JEB2NWERTCF6BFGE","UQWGOXGVBPM6SO6OMPTSJH7M"]},{"id":"DXOMKOYLLBV5W6EVUSF24PQ7","name":"Pistachio Lover (New)","variations":[{"id":"WYVMHXNHHRDGYNMQAFC4FNKW","name":"Starter","sku":"AMZ-ACA-023-01","cents":1495},{"id":"OTFVGJ23PT6AEXS5GQTSORRC","name":"Classic","sku":"AMZ-ACA-023-02","cents":1695},{"id":"WNKREYYLG5JBSXQMGSR3RIUA","name":"Power","sku":"AMZ-ACA-023-03","cents":1895},{"id":"4HCUELWU522PTKQPILL4W7JL","name":"Ultimate","sku":"AMZ-ACA-023-04","cents":2095}],"modifierLists":["EGSAFQHLUVNAVDX2FN3OUBLI","IF2Q2SP4DJEMLYG6X7PUKCC5","2N27BAT3CP2L5JWXX6GN4HHL","QSZWEPSDHADOBI2XQHQWD5KG","AIFJUBOEERDVSGTA2G4MLC3N","RKRIW35CQRXV3P6CAR6ZTQKV","UDJEAVEABMZF3YGLPFRS5K2F","TAAAW7Z2WDHAP2U7OAV6KUC3","T7KRWAKQZ45N7CUTPDVVAAMM","IASV7N55LYZ2JBQP5IEVAGSQ","JRRR5I6E4OUWGVWFAA7C2N3C","2V5AQAZ3TYORMIM7A5TPIFDX","RCB3XMO2JEB2NWERTCF6BFGE","JMAKXBNOP3775DIYY2WXW7V4"]},{"id":"JVNXCTQV6VXGDRP6NHLS5CII","name":"V.I.A. – Original AÇAÍ Bowl (New)","variations":[{"id":"4TC6HQ5XXCG57YDEPT5N4W34","name":"Starter","sku":"AMZ-ACA-029-01","cents":1195},{"id":"QCGHRTLYWGD564ZOX556Y524","name":"Classic","sku":"AMZ-ACA-029-02","cents":1395},{"id":"NG7IC3WZYDL4UJZO5U2JVOU7","name":"Power","sku":"AMZ-ACA-029-03","cents":1595},{"id":"DODDDNIONFNMRGYIMSCLOCJA","name":"Ultimate","sku":"AMZ-ACA-029-04","cents":1795}],"modifierLists":["EGSAFQHLUVNAVDX2FN3OUBLI","IF2Q2SP4DJEMLYG6X7PUKCC5","2N27BAT3CP2L5JWXX6GN4HHL","QSZWEPSDHADOBI2XQHQWD5KG","AIFJUBOEERDVSGTA2G4MLC3N","RKRIW35CQRXV3P6CAR6ZTQKV","N6C63UW3VYBMXXGUKJS567IB","TAAAW7Z2WDHAP2U7OAV6KUC3","T7KRWAKQZ45N7CUTPDVVAAMM","IASV7N55LYZ2JBQP5IEVAGSQ","JRRR5I6E4OUWGVWFAA7C2N3C","2V5AQAZ3TYORMIM7A5TPIFDX","RCB3XMO2JEB2NWERTCF6BFGE","JMAKXBNOP3775DIYY2WXW7V4"]},{"id":"S5JFT25DAA5TSLCGTEDFBAAW","name":"Zeus (New)","variations":[{"id":"KOGMTZUUJXADI62A3KN7IPQZ","name":"Starter","sku":"AMZ-ACA-031-01","cents":1795},{"id":"2OKIXON5UXICAV7GEUAGBEZ2","name":"Classic","sku":"AMZ-ACA-031-02","cents":1995},{"id":"JPH7C2I5C3ITGYPR2CWETAZP","name":"Power","sku":"AMZ-ACA-031-03","cents":2195},{"id":"XURIZ4UKLSUFOSRKT2R7O3PP","name":"Ultimate","sku":"AMZ-ACA-031-04","cents":2395}],"modifierLists":["EGSAFQHLUVNAVDX2FN3OUBLI","IF2Q2SP4DJEMLYG6X7PUKCC5","2N27BAT3CP2L5JWXX6GN4HHL","QSZWEPSDHADOBI2XQHQWD5KG","AIFJUBOEERDVSGTA2G4MLC3N","RKRIW35CQRXV3P6CAR6ZTQKV","CSA4WF42XYRPAVXPZHBA74I4","TAAAW7Z2WDHAP2U7OAV6KUC3","T7KRWAKQZ45N7CUTPDVVAAMM","IASV7N55LYZ2JBQP5IEVAGSQ","JRRR5I6E4OUWGVWFAA7C2N3C","2V5AQAZ3TYORMIM7A5TPIFDX","RCB3XMO2JEB2NWERTCF6BFGE","JMAKXBNOP3775DIYY2WXW7V4"]}],"modifierLists":[{"id":"2N27BAT3CP2L5JWXX6GN4HHL","name":"6. Nut (Crushed) (Extras & Add-Ons)","single":false,"mods":[{"id":"OEFNJCDUXFZJWIMNBIMEVITQ","name":"Pistachios (Crushed)","cents":300},{"id":"BMQ4PFGPNJXUIZKG2YC6GC72","name":"Macadamia (Crushed)","cents":300},{"id":"3PI7D34AORIIL5KTWWUNG3Y6","name":"Almonds (Crushed)","cents":250}]},{"id":"2V5AQAZ3TYORMIM7A5TPIFDX","name":"4. Dried Fruit (Extras & Add-Ons)","single":false,"mods":[{"id":"CTYTCO7FZYPTP73T3FXDMC46","name":"Dates (Organic)","cents":200},{"id":"XHVYWI4YNAVHMKBFT33XIZWT","name":"Figs (Organic)","cents":200}]},{"id":"ACIZZM4NQEWDNFWQZ6SVKKWS","name":"Custom Remove - Kinder Bueno Lover","single":false,"mods":[{"id":"YULSGDXCEN4A7UEAYDP76TJ7","name":"❌ No Strawberries","cents":0},{"id":"6B4PV5UKPUFV7USQAIABXYNR","name":"❌ No Banana","cents":0},{"id":"TUQSCQFJ77GJYA5ASMBHAYDF","name":"❌ No Granola","cents":0},{"id":"SCCL2S6MR3RRA2NUW3KVSYGH","name":"❌ No Bueno Sauce","cents":0},{"id":"GWPDD75TVKXWM6HZKDRIH6HG","name":"❌ No Kinder Bueno Stick","cents":0}]},{"id":"AFY4YLKC6L52L3USWPYT6XGS","name":"Custom Remove - Dubai Chocolate","single":false,"mods":[{"id":"USKM67K3EAGOKJTMTTKB7SQ7","name":"❌ No Strawberries","cents":0},{"id":"XPY7UD7R4NV2TP3KECTSQBCM","name":"❌ No Banana","cents":0},{"id":"MAYBZTUT5XAYBHJKVY4RITLG","name":"❌ No Granola","cents":0},{"id":"KN44PNDJGRI4P6D2Q2OYXBWA","name":"❌ No Dates (Organic)","cents":0},{"id":"K6MNEA66LVWKBLD4347HEK2P","name":"❌ No Chocolate Bar","cents":0},{"id":"PFNPNNPH5BGDP222ZOK27FTI","name":"❌ No Pistachio Kataifi","cents":0},{"id":"3EKAO5YHNKQSHDN4O3NKKD5L","name":"❌ No Pistachio Sauce","cents":0},{"id":"YD2D7A6OQAI5PAVXVVSNENUE","name":"❌ No Pistachio Nuts","cents":0},{"id":"5WAIR5I7PSKU5ORYPEJWLEVX","name":"❌ No Rose Petals","cents":0}]},{"id":"AIFJUBOEERDVSGTA2G4MLC3N","name":"8. Extras+ Fun (Extras & Add-Ons)","single":false,"mods":[{"id":"NJ3G4YOWM5KLGY5IYAWGLZLB","name":"Brownie Bites","cents":200},{"id":"X2VTKIBCR4NZVK4R3ZWUZNLI","name":"Chocolate Mini Bar","cents":100},{"id":"QG4DHZ3BNVKC6R64WBRRLESQ","name":"Kinder Bueno Stick","cents":200},{"id":"UBIUIJZAZHRYRK45ZW6QSSM5","name":"Nutella Biscuit","cents":150},{"id":"YEWP7LXAKVBWEGRLUC4M7UAC","name":"Biscoff Biscuit","cents":100},{"id":"II2K6T5HGQX4NN2CK4MPCTET","name":"Oreo Cookie","cents":100},{"id":"NST4LG4KKXX64XNCJQTHFJ6A","name":"Choc Chip mini Cookies","cents":100},{"id":"B2PVWAXIBL2RREKMJBKALGWW","name":"Biscoff Crumbs","cents":100},{"id":"5C7H356BSTVBZV2MXP2IIFF4","name":"Oreo Crumbs","cents":100},{"id":"GYN5DVR2DCIAYECPERE3ENBO","name":"Mochi","cents":200},{"id":"XRIXAOVHBX3YSLKJCFUKLGTE","name":"Marshmallows","cents":200},{"id":"GHCN2BU4LKUUVUHA54K55J53","name":"Rose Petals","cents":50}]},{"id":"BH6OKJABZ5RQQTHVYGPLSRLN","name":"Custom Remove - Amazona’s Signature","single":false,"mods":[{"id":"ACDPWLU3D5MQYGU4HQ53VZMK","name":"❌ No Strawberries","cents":0},{"id":"UXPAGA2V3ZLE4YNZKFBPOWQP","name":"❌ No Banana","cents":0},{"id":"6IPE3BLZKCSDPMDVXKDOHXIO","name":"❌ No Granola","cents":0},{"id":"5INTYLFZ4HTGUNTGHJBELI2W","name":"❌ No Coconut Milk Ice Cream","cents":0},{"id":"3UH4NO5422DL7NFLYWAFNU22","name":"❌ No Peanut Butter","cents":0},{"id":"EN3ZDUUBDWBKBI4JBFVFI4KE","name":"❌ No Coconut Shreds","cents":0},{"id":"BVHTSZTND63Z5JIM3FVWJY2B","name":"❌ No Chia Seeds","cents":0}]},{"id":"CSA4WF42XYRPAVXPZHBA74I4","name":"Custom Remove - Zeus","single":false,"mods":[{"id":"5AB6UTSTTXFR5DX4NU7APZAD","name":"❌ No Strawberries","cents":0},{"id":"BESJWB6VZ5FHYQRAEDTEXN7A","name":"❌ No Banana","cents":0},{"id":"GRXMAROJI5CF65B3SVIDJFBD","name":"❌ No Granola","cents":0},{"id":"RYU5S52IHCPBE6VBJTVEWHJ2","name":"❌ No Kiwi","cents":0},{"id":"YBPQK4HHSAVGMHVEGSOTYFBB","name":"❌ No Passionfruit","cents":0},{"id":"T7WZMF5GXEHSOSHQXPMV7XU5","name":"❌ No Passionfruit Pulp","cents":0},{"id":"NKO5NRPAXPNRNCI2FYX5NAVP","name":"❌ No Honey (Organic)","cents":0},{"id":"UYIGG42LR5QOZYPWRDZ5KZQS","name":"❌ No Coconut Shreds","cents":0},{"id":"LCYP4J6Z6HOZN4UVPYNDUHE6","name":"❌ No Goji Berries (Organic)","cents":0},{"id":"KKA34JOF2YTUHZCKZLULXN75","name":"❌ No 3 Mix Quinao","cents":0},{"id":"UTMYTBRNE4OJL4HN3VB6W47C","name":"❌ No Chia Seeds","cents":0},{"id":"UFOUKBGABPTMQJKRDS2OZWXZ","name":"❌ No Golden Flaxseeds","cents":0}]},{"id":"EGSAFQHLUVNAVDX2FN3OUBLI","name":"1. Drizzles & Spreads (Extras & Add-Ons)","single":false,"mods":[{"id":"HDYNFB4EFKXGF3JF2LTMSKHZ","name":"Pistachio Sauce","cents":300},{"id":"VQYPASL7CUA7JJDJRMBINMEG","name":"Honey (Organic)","cents":250},{"id":"B6OW2B74K57ABZCNNOI7W3ES","name":"Nutella","cents":200},{"id":"WR2T45SENLVNC3CTSXWNAYX7","name":"Biscoff","cents":200},{"id":"PKY7PC2EMOZSWUECV3E5JMQJ","name":"Bueno","cents":250},{"id":"MYZTBLQPEPDQHJ2VC6W2YPLW","name":"Chocolate (Italy)","cents":250},{"id":"YX6JJDHYPOEDYCUKCQRQWXUR","name":"Passionfruit Pulp","cents":200},{"id":"D24RY3ZKLGCKIF27NPSTY5MV","name":"Condensed Milk","cents":200},{"id":"KWKTDW7KS7L4KAHXMSQKB3OA","name":"Raspberries & Organic Chia Jam","cents":250}]},{"id":"GD3MU5EH2X3CNC74W5ZKNM7Y","name":"Custom Remove - Biscoff Lover","single":false,"mods":[{"id":"BEO54PJOD5LRIM5FZZP4W7ZP","name":"❌ No Strawberries","cents":0},{"id":"Z7MTNWLKQEVDFCGOLFEIFDXC","name":"❌ No Banana","cents":0},{"id":"CNYB3Z4QOBHMUU2LY6VESH5S","name":"❌ No Granola","cents":0},{"id":"X6FBQEI2J7XHJIB223O7UZKW","name":"❌ No Biscoff Sauce","cents":0},{"id":"BOHP6J3D2BHEHDTZXZHJI7KB","name":"❌ No Biscoff Crumbs","cents":0},{"id":"YOJGSKSTEGYGOEAFMAZGCNCZ","name":"❌ No Biscoff Biscuit","cents":0}]},{"id":"IASV7N55LYZ2JBQP5IEVAGSQ","name":"2. Dairy-Free Nut Butters (Extras & Add-Ons)","single":false,"mods":[{"id":"6ER7IVSMWYX5EDOLJ2M7WRFR","name":"Peanut Butter","cents":200},{"id":"QIWL63LKZLQTJE33IOZ6K7L6","name":"Almond Butter","cents":300}]},{"id":"IF2Q2SP4DJEMLYG6X7PUKCC5","name":"5. Superfood (Extras & Add-Ons)","single":false,"mods":[{"id":"QKHPY4XKZJHT3MEXFPMBEBFF","name":"Cacao nibs","cents":100},{"id":"XT7YKJW7FN6N6AIE5ZVSMDDA","name":"Chia Seeds","cents":100},{"id":"HWAQOKVNFNXLABLUYRTZSZBX","name":"Goji Berries (Organic)","cents":100},{"id":"DCLNZSNYXTQ23UN5TEO3LEWH","name":"3 Mix Quinoa","cents":100},{"id":"XYYIFVBTIVD6DT3WX6KZY7HJ","name":"Golden Flaxseeds","cents":100},{"id":"NYKI2BE6CKOKGKUNIGPZIH2D","name":"Shredded Coconut","cents":100}]},{"id":"ISATZQ2WDTFDS7RHQ2TVAHR4","name":"Custom Remove - Nutella Lover","single":false,"mods":[{"id":"B4IKZ63DPV7SLXPZSRGV57MJ","name":"❌ No Strawberries","cents":0},{"id":"7FT2A7CYBK6OM4LNNYHIK5NM","name":"❌ No Banana","cents":0},{"id":"C6VXD335B2G4ZD7D4GLUGJXC","name":"❌ No Granola","cents":0},{"id":"PO5WA7LHVLE7JKTJJWA67O6X","name":"❌ No Nutella Sauce","cents":0},{"id":"IWT7LLNMMS6X2B5GZMPUBNC2","name":"❌ No Nutella Biscuit","cents":0},{"id":"GTPAKNXCSUG2IYB5EGHB22NN","name":"❌ No Coconut Shreds","cents":0}]},{"id":"JMAKXBNOP3775DIYY2WXW7V4","name":"11. Yoghurt (Extras & Add-Ons)","single":false,"mods":[{"id":"TQSCI3T7TSCIGH4SQBXW2OPW","name":"Greek yoghurt","cents":250},{"id":"ETMOU3RX4FHY45BIFA2VSPQE","name":"Coconut yoghurt","cents":300}]},{"id":"JRRR5I6E4OUWGVWFAA7C2N3C","name":"3. Fresh Fruit (Extras & Add-Ons)","single":false,"mods":[{"id":"5PAH5MAM72Z56NHJAE47HWZL","name":"Banana","cents":200},{"id":"7VCBQNDN6NVFR53DDEYTWVLO","name":"Strawberries","cents":200},{"id":"NQ4UCYTWAV3BXOOEX6JOWFKM","name":"Blueberries","cents":200},{"id":"ZUUBVOEN6CIIZAG3KR2IT76Y","name":"Raspberries","cents":200},{"id":"RMPR5I6GKFBWUR6XANKYJI5V","name":"Kiwi","cents":200},{"id":"L2NEK624MEHQSE4XUVPB54NA","name":"Apple","cents":200},{"id":"XCPBFSSUXJAPPUPC4X6E2KKW","name":"Passionfruit","cents":200}]},{"id":"N6C63UW3VYBMXXGUKJS567IB","name":"Custom Remove - The O.G.","single":false,"mods":[{"id":"2YLRCOYSRECVFJOKGRTB5UVM","name":"❌No Strawberries","cents":0},{"id":"K2CQO2BKNTEXRZV46XB5H4XJ","name":"❌No Banana","cents":0},{"id":"ROJU6MAUWF4BYOXCFAIGEFEZ","name":"❌No Granola","cents":0}]},{"id":"QSZWEPSDHADOBI2XQHQWD5KG","name":"7. Granola (Extras & Add-Ons)","single":false,"mods":[{"id":"AK5CTGAZZIGMOV6J5C5LHKEG","name":"Granola (AMAZON POWER)","cents":200},{"id":"W3CN34O6MZVQNBBFUI2VXIIF","name":"Gluten-Free Granola","cents":250},{"id":"STEFYPKUETL7Z3RQGHKPWGDR","name":"Supergrains Granola","cents":250},{"id":"I5NXPAJIEJKGQUPS4555XHSY","name":"Paleo Probiotic Granola","cents":300},{"id":"6XDCBGEAPQCOG7DK4MXJYMTT","name":"Keto Granola","cents":300}]},{"id":"RCB3XMO2JEB2NWERTCF6BFGE","name":"10. Protein Powder (Extras & Add-Ons)","single":false,"mods":[{"id":"6J5DLRDMI5VDAJK66HKNVRYK","name":"Protein Powder (Plant-Based)","cents":400}]},{"id":"RKRIW35CQRXV3P6CAR6ZTQKV","name":"9. AMAZONA Specials (Extras & Add-Ons)","single":false,"mods":[{"id":"TVXK6BMBGHU2KQZH2IWTGXON","name":"Pistachio Kataifi (Dubai chocolate Filling)","cents":300},{"id":"M7THPHZGG4JI2H2WNJ2PO3JM","name":"Coconut Milk Ice Cream","cents":300},{"id":"TZ36MTLB7PEZD2KWHIONNQZL","name":"Thai Milk Tea Ice Cream","cents":300},{"id":"AN5PMRF7CQ3TNOKLUBMOWMIM","name":"Mango Ice Cream","cents":300}]},{"id":"T7KRWAKQZ45N7CUTPDVVAAMM","name":"Choose A Soft Serve Base","single":true,"mods":[{"id":"BQGEVAOWT4WTFUSB47DV64UO","name":"Organic pure Acai soft serve","cents":0,"def":true},{"id":"HSUBHH6WLA5GZ7KAYBP76ATU","name":"Twist (Organic pure Acai & Vegan Coconut soft serve)","cents":0},{"id":"YYMXUASJEEF7RO4FSKBREKYR","name":"Vegan Coconut soft serve","cents":0}]},{"id":"TAAAW7Z2WDHAP2U7OAV6KUC3","name":"Preparation Choice","single":true,"mods":[{"id":"KKOIHNQV37MWURYY2PPFBAT2","name":"Dine-in","cents":0,"def":true},{"id":"YD4PJXR7QDVUY6FIJCNR5KGF","name":"Takeaway (With Lid)","cents":0},{"id":"KCX2K6QUUXK26BUV7H4OHHGE","name":"Takeaway (No Lid)","cents":0}]},{"id":"TOKHHJ3JVRMU264FCTWKATEV","name":"Custom Remove - Amazona Warrior Protein+","single":false,"mods":[{"id":"GD3NHIIZFJBONEQJQS5VFRQJ","name":"❌ No Strawberries","cents":0},{"id":"5BRTRINEHL2FD5HQKQHDVEG2","name":"❌ No Banana","cents":0},{"id":"TQZEFRVI3J7MD5CJDM3IKO37","name":"❌ No Granola","cents":0},{"id":"LV6TJZZOOZAX3CF3KNWPKOWR","name":"❌ No Protein Powder","cents":0},{"id":"XVNSYZJBZOBBMIAC3VIOBQIW","name":"❌ No Greek Yogurt","cents":0},{"id":"BW5WDIIC4VKXI2N3SCFD45CW","name":"❌ No Peanut Butter","cents":0},{"id":"BZH7NYNPR2US6G2MGDAIIRLX","name":"❌ No Cacao Nibs","cents":0}]},{"id":"UDJEAVEABMZF3YGLPFRS5K2F","name":"Custom Remove - Pistachio Lover","single":false,"mods":[{"id":"NX64E33EZU4DFVY4HNO6TXDN","name":"❌ No Strawberries","cents":0},{"id":"FQJD5M5AGCFOEDV5ZYBOJGOI","name":"❌ No Banana","cents":0},{"id":"JOSEI62NU7BTN3OJNMSO4SB7","name":"❌ No Granola","cents":0},{"id":"S2U6HFBUHI6SL5A7MZUS3IKM","name":"❌ No Pistachio Sauce","cents":0},{"id":"XS4SNIVXBOL2OEOEHV6YKH5V","name":"❌ No Pistachio Nuts","cents":0},{"id":"TFHI6INOOIYLSCWESUX5VGDW","name":"❌ No Rose Petals","cents":0}]},{"id":"UQWGOXGVBPM6SO6OMPTSJH7M","name":"Custom Remove - PB&J","single":false,"mods":[{"id":"2IJKNNHVQ57MGUATNZHE4CND","name":"❌ No Strawberries","cents":0},{"id":"HRK7DXY3XHKG4RBKYNHOXSLN","name":"❌ No Banana","cents":0},{"id":"VBLLP6BTB2G6STDNRJ36USTG","name":"❌ No Granola","cents":0},{"id":"3LOPONUAPHHRYPF7L5RGO2SA","name":"❌ No Peanut Butter","cents":0},{"id":"WAFPIWIJAR5MCUUF4Y4FQNG4","name":"❌ No Raspberries & Organic Chia Jam (homemade)","cents":0}]}]};

/* ---------------------------------------------------------------- helpers */

class HttpError extends Error {
  constructor(status, code, message, extra) { super(message); this.status = status; this.code = code; this.extra = extra; }
}

function isSandbox(env) { return (env.SQUARE_ENV || 'sandbox').toLowerCase() !== 'production'; }
function baseUrl(env) { return isSandbox(env) ? 'https://connect.squareupsandbox.com' : 'https://connect.squareup.com'; }

async function square(env, method, path, body) {
  if (!env.SQUARE_ACCESS_TOKEN) throw new HttpError(500, 'NOT_CONFIGURED', 'SQUARE_ACCESS_TOKEN is not set');
  const res = await fetch(baseUrl(env) + path, {
    method,
    headers: {
      'Authorization': 'Bearer ' + env.SQUARE_ACCESS_TOKEN,
      'Square-Version': env.SQUARE_VERSION || SQUARE_VERSION_DEFAULT,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const first = (data.errors && data.errors[0]) || {};
    if (res.status === 401) {
      throw new HttpError(502, 'SQUARE_UNAUTHORIZED',
        `Square rejected the token (401 ${first.code || ''}). Check: token is a ${isSandbox(env) ? 'SANDBOX' : 'PRODUCTION'} token to match SQUARE_ENV, it has not been revoked, and the app has ORDERS_WRITE, PAYMENTS_WRITE, ITEMS_READ.`);
    }
    if (res.status === 403) throw new HttpError(502, 'SQUARE_FORBIDDEN', `Square refused (403 ${first.code || ''}): missing permission — ${first.detail || ''}`);
    throw new HttpError(502, 'SQUARE_ERROR', `Square ${res.status} ${first.code || ''}: ${first.detail || 'unknown error'}`, { field: first.field });
  }
  return data;
}

function json(data, status, cors) {
  return new Response(JSON.stringify(data), { status: status || 200, headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, cors || {}) });
}

function corsHeaders(req, env) {
  const origin = req.headers.get('Origin') || '';
  const allowed = env.ALLOWED_ORIGINS ? env.ALLOWED_ORIGINS.split(',').map(s => s.trim()).filter(Boolean) : DEFAULT_ORIGINS;
  if (!origin || !allowed.includes(origin)) return {};
  return { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400', 'Vary': 'Origin' };
}

const ID_RE = /^[A-Z0-9#]{4,64}$/;
const SKU_RE = /^[A-Z0-9][A-Z0-9-]{2,39}$/;
const norm = s => String(s || '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const PICKUP_PREP = 'takeaway (with lid)'; // default for "Preparation Choice" on pickup orders
const cents = m => (m && Number.isInteger(m.amount)) ? m.amount : 0;
const dollars = c => (c / 100).toFixed(2);

/* Reject only when Square explicitly says "not at this store". Some AMAZONA items
   (e.g. V.I.A.) carry no location list at all and are sold through channels, so a
   missing list is not treated as absence — Square itself has the final say. */
function atLocation(obj, loc) {
  if (!obj || obj.is_deleted) return false;
  if ((obj.absent_at_location_ids || []).includes(loc)) return false;
  const present = obj.present_at_location_ids || [];
  if (!obj.present_at_all_locations && present.length && !present.includes(loc)) return false;
  return true;
}
function soldOutAt(data, loc) {
  return (data.location_overrides || []).some(o => o.location_id === loc && o.sold_out);
}

/* ------------------------------------------------------- location + sandbox */

let LOCATION_CACHE = null;
async function locationId(env) {
  if (env.SQUARE_LOCATION_ID) return env.SQUARE_LOCATION_ID;
  if (!isSandbox(env)) return GORDON;
  if (LOCATION_CACHE) return LOCATION_CACHE;
  const { locations = [] } = await square(env, 'GET', '/v2/locations');
  const loc = locations.find(l => l.status === 'ACTIVE') || locations[0];
  if (!loc) throw new HttpError(500, 'NO_LOCATION', 'The Square account has no location');
  return (LOCATION_CACHE = loc.id);
}

/* Sandbox has its own IDs. Translate production IDs → sandbox IDs by name. */
let SANDBOX_MAP = null;
async function sandboxMap(env) {
  if (SANDBOX_MAP) return SANDBOX_MAP;
  const byKey = {};
  let cursor;
  do {
    const q = '/v2/catalog/list?types=ITEM,MODIFIER_LIST' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : '');
    const page = await square(env, 'GET', q);
    for (const o of page.objects || []) {
      if (o.type === 'ITEM') for (const v of o.item_data.variations || []) byKey['v|' + o.item_data.name + '|' + v.item_variation_data.name] = v.id;
      if (o.type === 'MODIFIER_LIST') for (const m of o.modifier_list_data.modifiers || []) byKey['m|' + o.modifier_list_data.name + '|' + m.modifier_data.name] = m.id;
    }
    cursor = page.cursor;
  } while (cursor);
  const map = {};
  for (const it of SNAPSHOT.items) for (const v of it.variations) { const k = byKey['v|' + it.name + '|' + v.name]; if (k) map[v.id] = k; }
  for (const l of SNAPSHOT.modifierLists) for (const m of l.mods) { const k = byKey['m|' + l.name + '|' + m.name]; if (k) map[m.id] = k; }
  if (Object.keys(map).length) SANDBOX_MAP = map;
  return map;
}

/* ------------------------------------------------------------ validation */

function parseCart(body) {
  if (!body || !Array.isArray(body.lines) || body.lines.length === 0) throw new HttpError(400, 'EMPTY_CART', 'Cart is empty');
  if (body.lines.length > MAX_LINES) throw new HttpError(400, 'CART_TOO_BIG', `At most ${MAX_LINES} lines per order`);
  return body.lines.map((l, i) => {
    const qty = Number(l.quantity || 1);
    const sku = l.sku ? String(l.sku).trim().toUpperCase() : null;
    if (sku && !SKU_RE.test(sku)) throw new HttpError(400, 'BAD_LINE', `Line ${i + 1}: bad SKU`);
    if (!sku && !ID_RE.test(String(l.variation_id || ''))) throw new HttpError(400, 'BAD_LINE', `Line ${i + 1}: missing sku or variation_id`);
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) throw new HttpError(400, 'BAD_QTY', `Line ${i + 1}: quantity must be 1–${MAX_QTY}`);
    // An option is an ID string, {id, quantity} or {name, quantity}. Names make the site POS-independent.
    const mods = (l.modifiers || []).map(m => typeof m === 'string' ? { id: m, quantity: 1 }
      : { id: m.id, name: m.name != null ? String(m.name).slice(0, 80) : undefined, quantity: Number(m.quantity || 1) });
    if (mods.length > MAX_MODS) throw new HttpError(400, 'BAD_LINE', `Line ${i + 1}: too many options`);
    for (const m of mods) {
      if (m.id != null && !ID_RE.test(String(m.id))) throw new HttpError(400, 'BAD_MODIFIER', `Line ${i + 1}: bad option id`);
      if (m.id == null && !(m.name && m.name.trim())) throw new HttpError(400, 'BAD_MODIFIER', `Line ${i + 1}: option needs id or name`);
      if (!Number.isInteger(m.quantity) || m.quantity < 1 || m.quantity > 10) throw new HttpError(400, 'BAD_MODIFIER', `Line ${i + 1}: bad option quantity`);
    }
    const note = typeof l.note === 'string' ? l.note.slice(0, 200) : undefined;
    return { sku, variation_id: sku ? null : l.variation_id, quantity: qty, modifiers: mods, note };
  });
}

/* Re-reads every variation, its item and the item's modifier lists from Square
   and returns priced lines. Throws on anything not orderable right now. */
async function priceCart(env, lines) {
  const loc = await locationId(env);
  // SKU → variation (the portable key; works the same in Sandbox once seeded)
  const skus = [...new Set(lines.filter(l => l.sku).map(l => l.sku))];
  if (skus.length) {
    const found = await Promise.all(skus.map(sku => square(env, 'POST', '/v2/catalog/search', {
      object_types: ['ITEM_VARIATION'], query: { exact_query: { attribute_name: 'sku', attribute_value: sku } }, limit: 10,
    })));
    const bySku = {};
    skus.forEach((sku, k) => {
      const hits = (found[k].objects || []).filter(o => !o.is_deleted && o.item_variation_data && String(o.item_variation_data.sku || '').toUpperCase() === sku);
      if (hits.length > 1) throw new HttpError(409, 'DUPLICATE_SKU', `SKU ${sku} is used by more than one item in Square`);
      if (hits.length === 1) bySku[sku] = hits[0].id;
    });
    lines.forEach((l, i) => {
      if (!l.sku) return;
      if (!bySku[l.sku]) throw new HttpError(409, 'ITEM_GONE', `Line ${i + 1}: this item is no longer on the menu`, { line: i + 1, sku: l.sku });
      l.variation_id = bySku[l.sku];
    });
  }
  if (isSandbox(env) && lines.some(l => !l.sku || l.modifiers.some(m => m.id))) {
    const map = await sandboxMap(env);
    for (const l of lines) {
      if (!l.sku) l.variation_id = map[l.variation_id] || l.variation_id;
      for (const m of l.modifiers) if (m.id) m.id = map[m.id] || m.id;
    }
  }
  const varIds = [...new Set(lines.map(l => l.variation_id))];
  const r1 = await square(env, 'POST', '/v2/catalog/batch-retrieve', { object_ids: varIds, include_related_objects: true });
  const objs = new Map();
  for (const o of [...(r1.objects || []), ...(r1.related_objects || [])]) objs.set(o.id, o);

  const listIds = new Set();
  for (const o of objs.values()) if (o.type === 'ITEM') for (const li of o.item_data.modifier_list_info || []) if (li.enabled !== false) listIds.add(li.modifier_list_id);
  const missingLists = [...listIds].filter(id => !objs.has(id));
  if (missingLists.length) {
    const r2 = await square(env, 'POST', '/v2/catalog/batch-retrieve', { object_ids: missingLists });
    for (const o of r2.objects || []) objs.set(o.id, o);
  }
  const modIndex = new Map(); // modifier id → { mod, list }
  for (const o of objs.values()) if (o.type === 'MODIFIER_LIST') for (const m of o.modifier_list_data.modifiers || []) modIndex.set(m.id, { mod: m, list: o });

  const priced = [];
  lines.forEach((l, i) => {
    const n = i + 1;
    const v = objs.get(l.variation_id);
    if (!v || v.type !== 'ITEM_VARIATION' || v.is_deleted) throw new HttpError(409, 'ITEM_GONE', `Line ${n}: this item is no longer on the menu`, { line: n });
    const item = objs.get(v.item_variation_data.item_id);
    if (!item || item.is_deleted || item.item_data.is_archived) throw new HttpError(409, 'ITEM_GONE', `Line ${n}: this item is no longer on the menu`, { line: n });
    const label = `${item.item_data.name} (${v.item_variation_data.name})`;
    if (!atLocation(item, loc) || !atLocation(v, loc)) throw new HttpError(409, 'NOT_AT_LOCATION', `Line ${n}: ${label} is not sold at this store`, { line: n });
    if (soldOutAt(v.item_variation_data, loc)) throw new HttpError(409, 'SOLD_OUT', `Line ${n}: ${label} is sold out`, { line: n });
    if (v.item_variation_data.pricing_type !== 'FIXED_PRICING') throw new HttpError(409, 'NOT_ONLINE', `Line ${n}: ${label} has no fixed price`, { line: n });

    const infos = new Map((item.item_data.modifier_list_info || []).filter(x => x.enabled !== false).map(x => [x.modifier_list_id, x]));
    // Option names → IDs, only within this item's enabled lists
    const byName = new Map();
    for (const listId of infos.keys()) {
      const list = objs.get(listId);
      for (const md of (list && list.modifier_list_data.modifiers) || []) {
        const k = norm(md.modifier_data.name);
        byName.set(k, byName.has(k) && byName.get(k) !== md.id ? 'AMBIGUOUS' : md.id);
      }
    }
    for (const m of l.modifiers) {
      if (m.id) continue;
      const id = byName.get(norm(m.name));
      if (!id) throw new HttpError(409, 'BAD_OPTION', `Line ${n}: "${m.name}" is not an option for ${label}`, { line: n, option: m.name });
      if (id === 'AMBIGUOUS') throw new HttpError(409, 'AMBIGUOUS_OPTION', `Line ${n}: "${m.name}" matches more than one option list`, { line: n, option: m.name });
      m.id = id;
    }
    // Single-choice lists left empty: pickup orders default to takeaway; others use Square's own default.
    const chosenLists = new Set(l.modifiers.map(m => modIndex.get(m.id) && modIndex.get(m.id).list.id));
    for (const listId of infos.keys()) {
      const list = objs.get(listId);
      if (!list || chosenLists.has(listId) || list.modifier_list_data.selection_type !== 'SINGLE') continue;
      const mods = list.modifier_list_data.modifiers || [];
      const pick = mods.find(md => norm(md.modifier_data.name) === PICKUP_PREP) || mods.find(md => md.modifier_data.on_by_default);
      if (pick && !pick.is_deleted && !soldOutAt(pick.modifier_data, loc)) l.modifiers.push({ id: pick.id, quantity: 1, auto: true });
    }
    const perList = new Map();
    let modCents = 0;
    const outMods = [];
    for (const m of l.modifiers) {
      const hit = modIndex.get(m.id);
      if (!hit || !infos.has(hit.list.id)) throw new HttpError(409, 'BAD_OPTION', `Line ${n}: an option is not available for ${label}`, { line: n });
      const md = hit.mod.modifier_data;
      if (hit.mod.is_deleted || md.hidden_online || !atLocation(hit.mod, loc) || soldOutAt(md, loc)) throw new HttpError(409, 'OPTION_UNAVAILABLE', `Line ${n}: ${md.name} is unavailable today`, { line: n });
      if (m.quantity > 1 && !hit.list.modifier_list_data.allow_quantities) throw new HttpError(400, 'BAD_OPTION', `Line ${n}: ${md.name} can only be added once`, { line: n });
      perList.set(hit.list.id, (perList.get(hit.list.id) || 0) + m.quantity);
      modCents += cents(md.price_money) * m.quantity;
      outMods.push({ id: m.id, quantity: m.quantity, name: md.name, cents: cents(md.price_money) });
    }
    for (const [listId, info] of infos) {
      const list = objs.get(listId);
      if (!list) continue;
      const count = perList.get(listId) || 0;
      const single = list.modifier_list_data.selection_type === 'SINGLE';
      const min = info.min_selected_modifiers > 0 ? info.min_selected_modifiers : 0;
      const max = info.max_selected_modifiers > 0 ? info.max_selected_modifiers : (single ? 1 : Infinity);
      if (count < min) throw new HttpError(400, 'OPTION_REQUIRED', `Line ${n}: please choose ${list.modifier_list_data.name}`, { line: n });
      if (count > max) throw new HttpError(400, 'TOO_MANY_OPTIONS', `Line ${n}: too many choices for ${list.modifier_list_data.name}`, { line: n });
    }
    const unit = cents(v.item_variation_data.price_money) + modCents;
    priced.push({ variation_id: l.variation_id, name: label, quantity: l.quantity, note: l.note, modifiers: outMods, unit_cents: unit, line_cents: unit * l.quantity });
  });
  return { location_id: loc, lines: priced, total_cents: priced.reduce((s, l) => s + l.line_cents, 0) };
}

/* ---------------------------------------------------------------- pickup */

function sydneyNow(now) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-AU', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now).map(p => [p.type, p.value]));
  return Number(parts.hour) * 60 + Number(parts.minute);
}

function parsePickup(body, now) {
  const p = body.pickup || {};
  const name = String(p.name || '').trim().slice(0, 60);
  const phone = String(p.phone || '').replace(/[^\d+]/g, '').slice(0, 16);
  const email = String(p.email || '').trim().slice(0, 120);
  if (name.length < 2) throw new HttpError(400, 'PICKUP_NAME', 'Please enter a name for the pickup order');
  if (phone && !/^\+?\d{8,15}$/.test(phone)) throw new HttpError(400, 'PICKUP_PHONE', 'Please check the phone number');
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, 'PICKUP_EMAIL', 'Please check the email address');
  const nowMin = sydneyNow(now);
  if (nowMin < OPEN_MIN || nowMin > LAST_ORDER_MIN) throw new HttpError(409, 'CLOSED', 'Online ordering is open 7:00am – 8:45pm (Sydney time)');
  let pickupAt = null;
  if (p.time) {
    const t = new Date(p.time);
    if (isNaN(t)) throw new HttpError(400, 'PICKUP_TIME', 'Pickup time is not valid');
    const ahead = (t - now) / 60000;
    if (ahead < PREP_MINUTES || ahead > 12 * 60) throw new HttpError(400, 'PICKUP_TIME', `Pickup time must be at least ${PREP_MINUTES} minutes from now, today`);
    const tm = sydneyNow(t);
    if (tm < OPEN_MIN || tm > 21 * 60) throw new HttpError(400, 'PICKUP_TIME', 'Pickup must be between 7:00am and 9:00pm');
    pickupAt = t.toISOString();
  }
  return { name, phone: phone || undefined, email: email || undefined, pickupAt, note: typeof p.note === 'string' ? p.note.slice(0, 200) : undefined };
}

/* -------------------------------------------------------------- handlers */

async function handleQuote(req, env) {
  const body = await req.json().catch(() => null);
  const priced = await priceCart(env, parseCart(body));
  return { environment: isSandbox(env) ? 'sandbox' : 'production', ...priced, total: dollars(priced.total_cents) };
}

async function handleCheckout(req, env, now) {
  const body = await req.json().catch(() => null);
  const lines = parseCart(body);
  const pickup = parsePickup(body || {}, now);
  const priced = await priceCart(env, lines);

  // The browser shows a total; if Square disagrees, stop and show the new prices.
  if (body.expected_total_cents != null && Number(body.expected_total_cents) !== priced.total_cents) {
    throw new HttpError(409, 'PRICE_CHANGED', `Prices have changed. New total A$${dollars(priced.total_cents)}`, { quote: priced });
  }

  const key = /^[A-Za-z0-9-]{16,64}$/.test(String(body.idempotency_key || '')) ? body.idempotency_key : crypto.randomUUID();
  const ref = 'WEB-' + key.replace(/-/g, '').slice(0, 8).toUpperCase();

  const order = {
    location_id: priced.location_id,
    reference_id: ref,
    source: { name: 'AMAZONA Online Menu' },
    pricing_options: { auto_apply_taxes: true },
    line_items: priced.lines.map(l => ({
      catalog_object_id: l.variation_id,
      quantity: String(l.quantity),
      note: l.note,
      modifiers: l.modifiers.map(m => ({ catalog_object_id: m.id, quantity: String(m.quantity) })),
    })),
    fulfillments: [{
      type: 'PICKUP',
      state: 'PROPOSED',
      pickup_details: Object.assign({
        recipient: { display_name: pickup.name, phone_number: pickup.phone, email_address: pickup.email },
        prep_time_duration: `PT${PREP_MINUTES}M`,
        note: pickup.note,
      }, pickup.pickupAt ? { schedule_type: 'SCHEDULED', pickup_at: pickup.pickupAt } : { schedule_type: 'ASAP' }),
    }],
  };

  const link = await square(env, 'POST', '/v2/online-checkout/payment-links', {
    idempotency_key: key,
    order,
    checkout_options: Object.assign({ allow_tipping: false, ask_for_shipping_address: false, merchant_support_email: 'hello@amazona.com.au' },
      env.SUCCESS_URL ? { redirect_url: env.SUCCESS_URL } : {}),
    pre_populated_data: Object.assign({}, pickup.email ? { buyer_email: pickup.email } : {}, pickup.phone ? { buyer_phone_number: pickup.phone } : {}),
  });

  const pl = link.payment_link || {};
  return {
    environment: isSandbox(env) ? 'sandbox' : 'production',
    url: pl.url, order_id: pl.order_id, reference: ref, idempotency_key: key,
    total: dollars(priced.total_cents), square_total: link.related_resources && link.related_resources.orders && link.related_resources.orders[0] ? dollars(cents(link.related_resources.orders[0].total_money)) : undefined,
    lines: priced.lines,
  };
}

async function verifyWebhook(req, env, raw) {
  if (!env.SQUARE_WEBHOOK_SIGNATURE_KEY || !env.WEBHOOK_URL) throw new HttpError(503, 'WEBHOOK_OFF', 'Webhook not configured');
  const sig = req.headers.get('x-square-hmacsha256-signature') || '';
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.SQUARE_WEBHOOK_SIGNATURE_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(env.WEBHOOK_URL + raw));
  const expected = btoa(String.fromCharCode(...new Uint8Array(mac)));
  if (expected.length !== sig.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0;
}

async function handleWebhook(req, env) {
  const raw = await req.text();
  if (!(await verifyWebhook(req, env, raw))) throw new HttpError(401, 'BAD_SIGNATURE', 'Signature check failed');
  const evt = JSON.parse(raw);
  const obj = (evt.data && evt.data.object) || {};
  const pay = obj.payment || {};
  // Phase 1B: record only. Square already puts paid orders into Order Manager / POS.
  console.log(JSON.stringify({ webhook: evt.type, event_id: evt.event_id, payment_id: pay.id, order_id: pay.order_id, status: pay.status }));
  return { ok: true };
}

async function handleSeed(req, env) {
  if (!isSandbox(env)) throw new HttpError(403, 'SANDBOX_ONLY', 'Seeding is only allowed in Sandbox');
  if (!env.ADMIN_KEY || req.headers.get('x-admin-key') !== env.ADMIN_KEY) throw new HttpError(401, 'ADMIN_ONLY', 'Wrong admin key');
  const existing = await sandboxMap(env);
  if (Object.keys(existing).length) return { ok: true, already_seeded: true, mapped: Object.keys(existing).length };
  const objects = [{ type: 'TAX', id: '#gst', tax_data: { name: 'GST', percentage: '10', inclusion_type: 'INCLUSIVE', calculation_phase: 'TAX_TOTAL_PHASE', applies_to_custom_amounts: true, enabled: true } }];
  for (const l of SNAPSHOT.modifierLists) objects.push({
    type: 'MODIFIER_LIST', id: '#' + l.id,
    modifier_list_data: { name: l.name, selection_type: l.single ? 'SINGLE' : 'MULTIPLE', allow_quantities: !l.single,
      modifiers: l.mods.map(m => ({ type: 'MODIFIER', id: '#' + m.id, modifier_data: { name: m.name, price_money: { amount: m.cents, currency: 'AUD' }, on_by_default: !!m.def } })) },
  });
  for (const it of SNAPSHOT.items) objects.push({
    type: 'ITEM', id: '#' + it.id,
    item_data: { name: it.name, product_type: 'FOOD_AND_BEV', tax_ids: ['#gst'],
      modifier_list_info: it.modifierLists.map(id => ({ modifier_list_id: '#' + id, enabled: true })),
      variations: it.variations.map(v => ({ type: 'ITEM_VARIATION', id: '#' + v.id, item_variation_data: { item_id: '#' + it.id, name: v.name, sku: v.sku, pricing_type: 'FIXED_PRICING', price_money: { amount: v.cents, currency: 'AUD' } } })) },
  });
  const res = await square(env, 'POST', '/v2/catalog/batch-upsert', { idempotency_key: crypto.randomUUID(), batches: [{ objects }] });
  SANDBOX_MAP = null;
  return { ok: true, created: (res.id_mappings || []).length };
}

async function handleHealth(env) {
  const out = { service: 'amazona-checkout', environment: isSandbox(env) ? 'sandbox' : 'production', token_set: !!env.SQUARE_ACCESS_TOKEN, webhook_set: !!env.SQUARE_WEBHOOK_SIGNATURE_KEY };
  if (env.SQUARE_ACCESS_TOKEN) {
    try { out.location_id = await locationId(env); out.square = 'ok'; }
    catch (e) { out.square = e.code || 'error'; out.detail = e.message; }
  }
  return out;
}

export default {
  async fetch(req, env) {
    const cors = corsHeaders(req, env);
    const { pathname } = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    try {
      if (req.method === 'GET' && pathname === '/health') return json(await handleHealth(env), 200, cors);
      if (req.method === 'POST' && pathname === '/quote') return json(await handleQuote(req, env), 200, cors);
      if (req.method === 'POST' && pathname === '/checkout') return json(await handleCheckout(req, env, new Date()), 200, cors);
      if (req.method === 'POST' && pathname === '/webhook') return json(await handleWebhook(req, env), 200);
      if (req.method === 'POST' && pathname === '/admin/seed-sandbox') return json(await handleSeed(req, env), 200, cors);
      return json({ error: 'NOT_FOUND' }, 404, cors);
    } catch (e) {
      if (e instanceof HttpError) return json(Object.assign({ error: e.code, message: e.message }, e.extra || {}), e.status, cors);
      console.error(e && e.stack || e);
      return json({ error: 'INTERNAL', message: 'Something went wrong. Please order at the counter or try again.' }, 500, cors);
    }
  },
};
