#!/usr/bin/env bash
# Bu depoya özel git ayarı: çeviri dosyaları anahtar anahtar birleşir.
git config merge.qrjson.name "QrAdisyon çeviri birleştirme"
git config merge.qrjson.driver "node scripts/merge-json.ts %O %A %B"
