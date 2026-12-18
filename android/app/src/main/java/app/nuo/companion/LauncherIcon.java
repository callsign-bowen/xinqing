package app.nuo.companion;

import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;

/**
 * 桌面图标跟着当前陪伴者走。
 * 安卓不允许用安装包以外的图片当桌面图标，所以每一只新形象都要先收进安装包：
 * 1. 各密度 mipmap 放入 ic_launcher_名字.png（以及 v26 自适应图标，如需单独一张）
 * 2. AndroidManifest 增加一个 android:enabled="false" 的 activity-alias
 * 3. 在下面的 ICONS 里加一行，网页里的陪伴者 id 与这里一致
 */
public final class LauncherIcon {
    private static final String PREFS = "nuo_launcher_icon";
    private static final String KEY = "mascot";

    private static final String[][] ICONS = {
            {"panda", "app.nuo.companion.icon.Panda"}
    };

    private LauncherIcon() {}

    public static void apply(Context context, String mascotId) {
        String chosen = "panda";
        String component = ICONS[0][1];
        if (mascotId != null) {
            for (String[] row : ICONS) {
                if (row[0].equals(mascotId)) {
                    chosen = row[0];
                    component = row[1];
                    break;
                }
            }
        }
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        if (chosen.equals(prefs.getString(KEY, "panda"))) {
            return;
        }
        PackageManager manager = context.getPackageManager();
        String packageName = context.getPackageName();
        for (String[] row : ICONS) {
            int state = row[1].equals(component)
                    ? PackageManager.COMPONENT_ENABLED_STATE_ENABLED
                    : PackageManager.COMPONENT_ENABLED_STATE_DISABLED;
            manager.setComponentEnabledSetting(
                    new ComponentName(packageName, row[1]),
                    state,
                    PackageManager.DONT_KILL_APP);
        }
        prefs.edit().putString(KEY, chosen).apply();
    }
}
