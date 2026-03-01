# Codebase Atlas Kullanim Kilavuzu (Turkce)

## 1. Codebase Atlas Nedir

Codebase Atlas, React + TypeScript tabanli bir frontend projesinin yapisal haritasini cikarmaya yarayan yerel bir gelistirici aracidir.

Su senaryolar icin tasarlandi:

- buyuk kod tabanlari
- Vite tabanli React projeleri
- intranet veya internetten izole ortamlar
- sadece gelistirme zamani analizi

Taranan uygulamanin kodunu degistirmez.

## 2. Bugun Neleri Gorebilirsiniz

### Yapisal analiz

Su bilgileri gorebilirsiniz:

- hangi dosya hangi dosyayi import ediyor
- hangi React component hangi baska componenti render ediyor
- bir componentin tekrarli kullanim orneklerini
- JSX kullanim noktalarinda prop isimleri ve basit statik deger ozetlerini
- `useState`, `useEffect`, `useMemo` ve `useContext` icin temel hook iliskilerini
- Vite uygulamasi icin muhtemel giris noktalarini
- cozumlenemeyen import veya semboller icin unresolved baglantilari

### Viewer icinde

Viewer ekraninda sunlar var:

- component adi veya dosya yoluna gore arama
- Graph ve Tree gorunumu
- sadece `component`, sadece `file` veya ikisini birden filtreleme
- secili node etrafinda yakin komsulara odaklanma
- details panel icinde gelen ve giden baglantilari gorme
- secili component icin kullanim orneklerini gorme
- secili component icin hook ozeti ve temel hook baglantilarini gorme

## 3. Henuz Neleri Goremiyorsunuz

Mevcut MVP derin davranissal analiz yapmiyor.

Su an guvenilir sekilde goremezsiniz:

- her kullanim noktasindaki runtime prop degerlerini
- tam bir fonksiyon cagrisi akisi
- `useEffect` icin tam tetiklenme sirasi
- reducer akisini
- tam context update zincirlerini

Runtime paketi bu alan icin temel bir iskelet iceriyor, fakat henuz viewer ile entegre tam bir overlay sistemi degil.

## 4. Kurulum

Repo kokunden baslayin:

```sh
cd /path/to/codebase-atlas
```

Bagimliliklari kurun:

```sh
npx pnpm install
```

Workspace build alin:

```sh
npx pnpm -r build
```

Analyzer testlerini calistirin:

```sh
npx pnpm --filter @codebase-atlas/analyzer test
```

## 5. Hedef Uygulamayi Tarama

Herhangi bir harici React + TypeScript hedef uygulamayi kullanabilirsiniz. Mevcut kurulumda `atlas-dummy-app`, `codebase-atlas` ile ayni seviyede kardes klasor olarak duruyor.

Bunu taramak icin:

```sh
node packages/cli/dist/index.cjs scan ../atlas-dummy-app
```

Bu komut su dosyayi uretir:

- `../atlas-dummy-app/.codebase-atlas/graph.json`

Komut cikisinda genelde sunlari gorursunuz:

- taranan dosya sayisi
- bulunan component sayisi
- toplam edge sayisi
- unresolved import sayisi

## 6. Viewer Acma

Gerekirse once viewer build alin:

```sh
npx pnpm --filter @codebase-atlas/viewer run build
```

Sonra yerel viewer server'i baslatin:

```sh
node packages/cli/dist/index.cjs view ../atlas-dummy-app --no-open
```

Ardindan tarayicida su adrese gidin:

- [http://127.0.0.1:4310](http://127.0.0.1:4310)

## 7. Grafi Nasil Okumalisiniz

### File node'lari

Bunlar kaynak dosyalari temsil eder. Dosya import baglantilari bunlar arasindadir.

### Component node'lari

Bunlar analyzer tarafindan tespit edilen React componentleridir. `uses` baglantilari bunlar arasindadir.

### Unresolved node'lar

Analyzer bir importu veya sembolu tam izleyemezse ortaya cikar. Bunlari kesin kanit gibi degil, kuvvetli ipucu gibi okumalisiniz.

## 8. Guvenlik Notlari

- Scanner kullanici kodunu calistirmaz.
- Harici servislere istek atmaz.
- Telemetry veya analytics yoktur.
- Air-gapped ve intranet kullanimina uygundur.

## 9. Bundan Sonra En Degerli Gelistirme

Daha derin gorunurluk isteniyorsa en yuksek getirili bir sonraki adim sunlardir:

1. JSX kullanim noktalarinda prop'lari cikarmak
2. hook farkindalikli state ve effect akis modeli kurmak
3. runtime render trace verisini viewer icine baglamak
