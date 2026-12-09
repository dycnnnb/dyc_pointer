import sys
import unittest
from unittest.mock import patch


@unittest.skipUnless(sys.platform == "win32", "Requires Windows registry APIs")
class TransparencyStartupTests(unittest.TestCase):
    def setUp(self):
        from anywhere import windows_glass

        self.glass = windows_glass
        self.registry = windows_glass.winreg
        for name in ("OpenKey", "QueryValueEx", "CreateKeyEx", "SetValueEx"):
            replacement = patch.object(self.registry, name)
            replacement.start()
            self.addCleanup(replacement.stop)

    def test_does_not_rewrite_an_enabled_setting(self):
        self.registry.QueryValueEx.return_value = (1, self.registry.REG_DWORD)
        self.assertTrue(self.glass.enable_system_transparency())
        self.registry.CreateKeyEx.assert_not_called()

    def test_enables_the_current_users_setting_when_disabled(self):
        self.registry.QueryValueEx.return_value = (0, self.registry.REG_DWORD)
        self.assertTrue(self.glass.enable_system_transparency())
        create = self.registry.CreateKeyEx
        create.assert_called_once_with(self.registry.HKEY_CURRENT_USER, self.glass._PERSONALIZE,
                                       0, self.registry.KEY_SET_VALUE)
        key = create.return_value.__enter__.return_value
        self.registry.SetValueEx.assert_called_once_with(key, "EnableTransparency", 0, self.registry.REG_DWORD, 1)

    def test_denied_write_preserves_the_clear_glass_fallback(self):
        self.registry.QueryValueEx.return_value = (0, self.registry.REG_DWORD)
        self.registry.CreateKeyEx.side_effect = PermissionError
        self.assertFalse(self.glass.enable_system_transparency())
