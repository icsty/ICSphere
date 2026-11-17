import unittest
from probe import evidence


class EvidenceTests(unittest.TestCase):
    def test_clear_evidence_is_not_approval(self):
        result = evidence([{'rec_texts': ['2024-000001', 'BSINFOTECH'], 'rec_scores': [.99, .99]}])
        self.assertEqual(result['outcome'], 'readable_evidence')
        self.assertIsNone(result['academic'])

    def test_uncertain_missing_and_conflicting_identity(self):
        for texts, scores in [([], []), (['BSINFOTECH'], [.99]),
                              (['2024-000001', 'BSINFOTECH'], [.2, .99]),
                              (['2024-000001', '2024-000002', 'BSINFOTECH'], [.99] * 3),
                              (['2024-000001', 'BSCS'], [.99, .99])]:
            self.assertEqual(evidence([{'rec_texts': texts, 'rec_scores': scores}])['outcome'],
                             'manual_review_required')


if __name__ == '__main__':
    unittest.main()
