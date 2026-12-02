# Duplicate Strapi records, 2026-10-24

Read-only analysis of the cached Strapi pages (`~/dev/shalom/data/raw/strapi/{comments,threads,responsas}/*.json` on the dev server). Nothing was deleted or modified.

A group = identical body, same author and same parent, found more than once. The earliest record is the one to **keep**; the others are the **extra copies** (candidates for deletion, by `documentId` in the Strapi admin). No names or emails are listed.

Totals: 13 groups (10 comment, 1 thread, 2 responsa), 17 extra copies. Copies were created 0.5 to 12.0 s after the original (one 12 s gap is longer than the later 10 s guard window), between 2026-01-04 and 2026-07-13; none later (the 10 s server guard, commit 2bce613, was authored 2026-07-03 and merged afterwards).

## Comments (10 groups, 890 cached records)

### 1. parent `question-1767522972525`
- keep: id 766, documentId `a0ie2x9lwcyyavm11tpoeiq5`, slug `comment-1767555861918`, created 2026-01-04T19:44:21.930Z
- extra: id 768, documentId `nlfqyihv32gd9dw4r1qd73ci`, slug `comment-1767555862442`, created 2026-01-04T19:44:22.455Z (+0.5 s)

### 2. parent `question-1768216052791`
- keep: id 808, documentId `n7k8so5j8h2vw0man5qu2saj`, slug `comment-1768227238816`, created 2026-01-12T14:13:58.831Z
- extra: id 810, documentId `lr9vv8iw0yjib8rlh45jk63w`, slug `comment-1768227239334`, created 2026-01-12T14:13:59.347Z (+0.5 s)

### 3. parent `question-1774414426030`
- keep: id 1311, documentId `bxypf5z6mguywb8wi4iinery`, slug `comment-1774424031786`, created 2026-03-25T07:33:51.935Z
- extra: id 1313, documentId `nta16w7lo1y4kjuubaknf7zd`, slug `comment-1774424034710`, created 2026-03-25T07:33:54.801Z (+2.9 s)

### 4. parent `question-1772724541479`
- keep: id 1359, documentId `daq38dnxkkm0aeospoonspa3`, slug `comment-1774896468706`, created 2026-03-30T18:47:48.837Z
- extra: id 1361, documentId `hl0uvdtkm49wlrej6by2zuv7`, slug `comment-1774896470363`, created 2026-03-30T18:47:50.456Z (+1.6 s)

### 5. parent `question-1775936933167`
- keep: id 1496, documentId `a3sggc7jkzzzelh5ldf2rr45`, slug `comment-1776233360273`, created 2026-04-15T06:09:20.354Z
- extra: id 1498, documentId `vulsxa0q181gc16ycowppacp`, slug `comment-1776233362520`, created 2026-04-15T06:09:22.537Z (+2.2 s)

### 6. parent `question-1779651552891`
- keep: id 1703, documentId `xurearii87dxjcx9pt47v6ey`, slug `comment-1780396545406`, created 2026-06-02T10:35:45.544Z
- extra: id 1705, documentId `zht83frcvaufi0dh5ao0kkkb`, slug `comment-1780396546601`, created 2026-06-02T10:35:46.614Z (+1.1 s)
- extra: id 1707, documentId `gdtrfbwehdp4p0flzhqbghbi`, slug `comment-1780396547229`, created 2026-06-02T10:35:47.249Z (+1.7 s)

### 7. parent `question-1774439599493`
- keep: id 1731, documentId `rkpdrue2aqoyqwanp65ha4df`, slug `comment-1780606078024`, created 2026-06-04T20:47:58.098Z
- extra: id 1733, documentId `d2b7y3ixnutoc3y5so995i15`, slug `comment-1780606081406`, created 2026-06-04T20:48:01.427Z (+3.3 s)

### 8. parent `question-1781273718796`
- keep: id 1757, documentId `ok8hxmq1lm6e5wlpszg1qhft`, slug `comment-1781474169957`, created 2026-06-14T21:56:10.021Z
- extra: id 1759, documentId `kgp2fkzmgc0afdeqj0f6qz4h`, slug `comment-1781474172174`, created 2026-06-14T21:56:12.199Z (+2.2 s)
- extra: id 1761, documentId `jhw9n8geyultje06hc5gg0yf`, slug `comment-1781474173590`, created 2026-06-14T21:56:13.603Z (+3.6 s)

### 9. parent `question-1781626063039`
- keep: id 1769, documentId `gk84v25tbxtosshkcha1gufr`, slug `comment-1781627180169`, created 2026-06-16T16:26:20.249Z
- extra: id 1771, documentId `fvqs2s38v88vwsoyh9qyy5rc`, slug `comment-1781627182492`, created 2026-06-16T16:26:22.511Z (+2.3 s)

### 10. parent `question-1783951068890`
- keep: id 1843, documentId `mrj3sanrbf9p2371vuynahej`, slug `comment-1783958496004`, created 2026-07-13T16:01:36.154Z
- extra: id 1845, documentId `zwzzcrhw0bo2azttdh34123m`, slug `comment-1783958498862`, created 2026-07-13T16:01:38.877Z (+2.7 s)
- extra: id 1847, documentId `pi0a4flm0xdo9v0hnit0vw1i`, slug `comment-1783958500341`, created 2026-07-13T16:01:40.361Z (+4.2 s)
- extra: id 1849, documentId `vwexbtxfq4ii2sahy830ziip`, slug `comment-1783958501774`, created 2026-07-13T16:01:41.789Z (+5.6 s)

## Threads (1 groups, 73 cached records)

### 11. parent `comment-1783966969883`
- keep: id 105, documentId `dbfuqr0mcbh9gcvd7vbxf576`, slug `thread-1783969012799`, created 2026-07-13T18:56:53.031Z
- extra: id 107, documentId `lqss4hfcvgwnv15hqftsjvjz`, slug `thread-1783969014056`, created 2026-07-13T18:56:54.079Z (+1.0 s)

## Responsas (2 groups, 563 cached records)

### 12. parent `None`
- keep: id 1893, documentId `wnf8jn6hr25fe1ujp3ifis9u`, slug `question-1781984869741`, created 2026-06-20T19:47:50.586Z
- extra: id 1887, documentId `w5w08gy9xx4a7l72ltdc8ay7`, slug `question-1781984876454`, created 2026-06-20T19:47:56.569Z (+6.0 s)

### 13. parent `None`
- keep: id 1951, documentId `k64rfn15qu9ebjhzyiuhazur`, slug `question-1783192590823`, created 2026-07-04T19:16:32.174Z
- extra: id 1945, documentId `t51a4kkl2cvs2buki7qggfof`, slug `question-1783192604080`, created 2026-07-04T19:16:44.176Z (+12.0 s)
