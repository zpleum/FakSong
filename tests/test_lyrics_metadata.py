import unittest

from server import _lyrics_metadata, _lyrics_query_variants


class LyricsMetadataTests(unittest.TestCase):
    def test_artist_first_feature_and_bilingual_title(self):
        track = {
            "title": "BOWKYLION Ft. NONT TANONT - ที่คั่นหนังสือ (Sometimes) [Official MV]",
            "author": "What The Duck",
        }
        self.assertEqual(_lyrics_metadata(track), ("ที่คั่นหนังสือ (Sometimes)", "BOWKYLION"))
        queries = _lyrics_query_variants(track)
        self.assertIn("ที่คั่นหนังสือ BOWKYLION", queries)
        self.assertIn("Sometimes BOWKYLION", queries)
        self.assertIn("ที่คั่นหนังสือ NONT TANONT", queries)

    def test_feature_credit_with_latin_alias(self):
        track = {
            "title": "สลักจิต - ป๊อบ ปองกูล (POP PONGKOOL) FEAT.DA ENDORPHINE [Official MV]",
            "author": "BOXX MUSIC",
        }
        self.assertEqual(_lyrics_metadata(track), ("สลักจิต", "ป๊อบ ปองกูล"))
        self.assertIn("สลักจิต POP PONGKOOL", _lyrics_query_variants(track))

    def test_collaboration_with_japanese_brackets(self):
        track = {
            "title": "ดึงดัน - COCKTAIL X ตั๊ก ศิริพร (JOOX 100x100 SEASON 2)「Official MV」",
            "author": "Genie Records",
        }
        self.assertEqual(_lyrics_metadata(track), ("ดึงดัน", "COCKTAIL"))
        self.assertIn("ดึงดัน ตั๊ก ศิริพร", _lyrics_query_variants(track))

    def test_preserves_song_subtitle(self):
        track = {"title": "เอเชียเซเว่น Loop (ฉันจึงวนกลับมา)", "author": "เอเชียเซเว่น"}
        self.assertEqual(_lyrics_metadata(track), ("Loop (ฉันจึงวนกลับมา)", "ASIA7"))

    def test_pipe_wrapped_video_label(self):
        track = {"title": "ไม่ให้ไป - Three Man Down |Official MV|", "author": "GeneLab"}
        self.assertEqual(_lyrics_metadata(track), ("ไม่ให้ไป", "Three Man Down"))


if __name__ == "__main__":
    unittest.main()
