"use strict";

function createPotManagement({node, link, nameOf, runPath, number}) {
    let individualId, confirmation, canWrite;

    function resetConfirmation() {
        confirmation = undefined;
        ui("confirm-deletion").checked = false;
        ui("delete-permanently").disabled = true;
        ui("delete-pot").hidden = true;
        ui("deletion-impact").replaceChildren();
    }

    function showArchived(individuals) {
        const archived = individuals.filter(individual => individual.archived);
        const shelf = ui("archived-shelf");
        shelf.hidden = !archived.length;
        if (shelf.hidden) shelf.open = false;
        ui("archived-count").textContent = archived.length ? "（" + number(archived.length) + "）" : "";
        ui("archived-pots").replaceChildren(...archived.map(individual => {
            const row = node("li");
            row.append(link(nameOf(individual), runPath(individual.id)));
            return row;
        }));
    }

    function showImpact(plan) {
        const impact = ui("deletion-impact");
        if (plan.blockers.length) {
            const list = node("ul");
            for (const reason of plan.blockers) list.append(node("li", "", reason));
            impact.replaceChildren(node("p", "", "参照があるため、この個体は完全削除できません。記録を残して片付けることはできます。"), list);
            return;
        }
        confirmation = plan.token;
        const {observations, snapshots, records} = plan.keys;
        impact.replaceChildren(node("p", "", nameOf(plan.individual) + " と、観察 " + number(observations.length) +
            "件、モデル保存点 " + number(snapshots.length) + "件、日誌・しおりなどの記録 " + number(records.length) +
            "件をこのブラウザから削除します。"),
        node("p", "muted caption", "復元には、事前に書き出したバックアップが必要です。"));
        ui("delete-pot").hidden = false;
    }

    function renderIndividual(individual) {
        const id = individual.id;
        resetConfirmation();
        if (individualId !== id) {
            ui("pot-management").open = false;
            ui("delete-options").open = false;
        }
        individualId = id;
        const archived = Boolean(individual.archived);
        ui("archive-pot").textContent = archived ? "ベランダに戻す" : "鉢を片付ける";
        ui("archive-description").textContent = archived ?
            "片付け済みです。ベランダに戻すと、個体の棚にふたたび表示されます。" :
            "片付けると個体の棚から外れます。観察や来歴は残り、いつでも戻せます。";
        ui("archive-pot").onclick = () => {
            if (training) return;
            perform(async () => {
                await setPotArchived(db, id, !archived);
                await refresh(id);
                announce(archived ? "鉢をベランダに戻しました。" : "鉢を片付けました。");
            }, true);
        };
        ui("check-deletion").onclick = () => {
            if (training) return;
            resetConfirmation();
            perform(async () => { showImpact(await previewPotDeletion(db, id)); });
        };
        ui("delete-pot").onsubmit = event => {
            event.preventDefault();
            if (training || !confirmation || !ui("confirm-deletion").checked) return;
            const checked = confirmation;
            perform(async () => {
                await deletePot(db, id, checked);
                resetConfirmation();
                clearLink("backup-link");
                history.pushState(null, "", "#home");
                announce("個体と関連する記録を削除しました。");
                try { await refresh(); }
                catch { announce("個体は削除済みです。一覧を確認するにはページを開き直してください。", true); }
            }, true);
        };
    }

    function controls(writable) {
        canWrite = writable && !training;
        ui("manage-busy").hidden = !training;
        ui("delete-permanently").disabled = !canWrite || !confirmation || !ui("confirm-deletion").checked;
    }

    document.getElementById("confirm-deletion").onchange = () => controls(canWrite);
    document.getElementById("pot-management").ontoggle = event => {
        if (!event.currentTarget.open) resetConfirmation();
    };
    document.getElementById("delete-options").ontoggle = event => {
        if (!event.currentTarget.open) resetConfirmation();
    };

    return {showArchived, renderIndividual, controls};
}
