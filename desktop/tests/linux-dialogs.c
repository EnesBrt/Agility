// Run only in the disposable Xvfb display of the Linux desktop check.
// libxdo is already a build dependency. Match the PID and exact dialog title.
#include <stdio.h>
#include <string.h>
#include <stdlib.h>
#include <unistd.h>
#include <xdo.h>

static void require(int ok, const char *message) {
    if (!ok) {
        fprintf(stderr, "GTK dialog test: %s\n", message);
        exit(1);
    }
}

static Window find_dialog(xdo_t *xdo, int pid, const char *title, Window previous) {
    xdo_search_t query = {0};
    query.pid = pid;
    query.winname = title;
    query.max_depth = -1;
    query.only_visible = 1;
    query.require = SEARCH_ALL;
    query.searchmask = SEARCH_NAME | SEARCH_PID | SEARCH_ONLYVISIBLE;
    for (int attempt = 0; attempt < 250; attempt++) {
        Window *windows = NULL, result = 0;
        unsigned count = 0;
        require(!xdo_search_windows(xdo, &query, &windows, &count), "window lookup failed");
        for (unsigned i = 0; i < count; i++)
            if (windows[i] != previous) result = windows[i];
        free(windows);
        if (result) return result;
        usleep(100000);
    }
    fprintf(stderr, "GTK dialog did not appear: %s\n", title);
    exit(1);
}

static void key(xdo_t *xdo, Window dialog, const char *keys) {
    Window focus = 0;
    require(!xdo_get_focused_window(xdo, &focus) && focus == dialog, "lost dialog focus");
    require(!xdo_send_keysequence_window(xdo, CURRENTWINDOW, keys, 25000), "could not send key");
}

int main(int argc, char **argv) {
    const char *runner = getenv("RUNNER_ENVIRONMENT");
    require(argc == 3 && runner && !strcmp(runner, "github-hosted"), "requires an isolated runner");
    const int pid = atoi(argv[1]);
    require(pid > 0 && argv[2][0] == '/', "invalid test parameters");
    xdo_t *xdo = xdo_new(NULL);
    require(xdo != NULL, "no Xvfb display");
    Window owner = find_dialog(xdo, pid, "^Agility Smoke$", 0);
    require(!xdo_focus_window(xdo, owner), "could not activate the app");
    Window dialog = 0;
    for (int i = 0; i < 4; i++) {
        const char *title = i < 2 ? "^Create a backup$" : "^Choose an Agility backup$";
        dialog = find_dialog(xdo, pid, title, dialog);
        printf("GTK picker %d of 4: %s\n", i + 1, title);
        fflush(stdout);
        // Xvfb has no window manager to activate a mapped modal dialog.
        usleep(350000);
        require(!xdo_focus_window(xdo, dialog), "could not focus dialog");
        usleep(150000);
        if (i % 2 == 0) {
            key(xdo, dialog, "Escape");
        } else {
            if (i == 3) key(xdo, dialog, "ctrl+l");
            key(xdo, dialog, "ctrl+a");
            require(!xdo_enter_text_window(xdo, CURRENTWINDOW, argv[2], 12000), "could not enter test path");
            usleep(300000);
            key(xdo, dialog, "Return");
        }
        // In Xvfb there is no desktop shell to reactivate the parent.
        usleep(350000);
        require(!xdo_focus_window(xdo, owner), "could not reactivate the app");
    }
    xdo_free(xdo);
    return 0;
}
