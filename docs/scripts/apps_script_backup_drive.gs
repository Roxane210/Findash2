/**
 * ============================================================================
 * FinDash (Lot 2 v4.3.0) — Sauvegarde native hebdomadaire sur Google Drive
 * ============================================================================
 *
 * Ce script duplique automatiquement votre classeur FinDash_Master chaque
 * dimanche soir dans le dossier Google Drive « Archives_FinDash » et conserve
 * les 12 dernières copies hebdomadaires (environ 3 mois d'historique natif,
 * indépendant du NAS et hors quota du Compte de Service).
 *
 * Aucune cellule du classeur source n'est jamais modifiée.
 *
 * INSTALLATION PAS À PAS :
 * 1. Ouvrez votre classeur « FinDash_Master » dans Google Sheets.
 * 2. Cliquez sur Extensions > Apps Script.
 * 3. Supprimez le contenu par défaut et collez l'intégralité de ce fichier.
 * 4. Enregistrez le projet (icône disquette ou Ctrl+S), nommez-le
 *    « Backup FinDash Weekly ».
 * 5. Vérifiez dans Paramètres du projet que le fuseau horaire est
 *    « Europe/Paris ».
 * 6. Dans la barre du haut, sélectionnez la fonction
 *    « installWeeklyBackupTrigger » puis cliquez sur « Exécuter ».
 * 7. Acceptez les autorisations Google Drive demandées (1 seule fois).
 *
 * Vous pouvez également lancer « backupFinDashMasterWeekly » manuellement
 * à tout moment pour créer une archive immédiate.
 */

var BACKUP_FOLDER_NAME = 'Archives_FinDash';
var BACKUP_FILE_PREFIX = 'FinDash_Master - Backup ';
var MAX_COPIES_TO_KEEP = 12;
var PARIS_TIMEZONE = 'Europe/Paris';

/**
 * Crée une copie native horodatée du classeur actif dans Archives_FinDash
 * puis purge les copies excédentaires au-delà des 12 plus récentes.
 */
function backupFinDashMasterWeekly() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    throw new Error('Aucun classeur Google Sheets actif trouvé.');
  }

  var sourceFile = DriveApp.getFileById(ss.getId());
  var backupFolder = getOrCreateBackupFolder_(BACKUP_FOLDER_NAME);

  var dateStr = Utilities.formatDate(new Date(), PARIS_TIMEZONE, 'yyyy-MM-dd');
  var backupName = BACKUP_FILE_PREFIX + dateStr;

  // Copie native complète (formules, onglets, mise en forme) — lecture seule sur la source
  var createdCopy = sourceFile.makeCopy(backupName, backupFolder);
  Logger.log('Archive hebdomadaire créée : %s (%s)', createdCopy.getName(), createdCopy.getId());

  var trashedCount = rotateOldBackups_(backupFolder, MAX_COPIES_TO_KEEP);
  Logger.log('Rotation terminée : %s ancienne(s) archive(s) placée(s) dans la corbeille.', trashedCount);
}

/**
 * Installe en 1 clic le déclencheur automatique chaque dimanche entre 22h et 23h.
 * Supprime au préalable tout ancien déclencheur pointant vers backupFinDashMasterWeekly.
 */
function installWeeklyBackupTrigger() {
  var existingTriggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < existingTriggers.length; i++) {
    if (existingTriggers[i].getHandlerFunction() === 'backupFinDashMasterWeekly') {
      ScriptApp.deleteTrigger(existingTriggers[i]);
    }
  }

  ScriptApp.newTrigger('backupFinDashMasterWeekly')
    .timeBased()
    .everyWeeks(1)
    .onWeekDay(ScriptApp.WeekDay.SUNDAY)
    .atHour(22)
    .create();

  Logger.log(
    'Déclencheur hebdomadaire installé : backupFinDashMasterWeekly chaque dimanche entre 22h et 23h.'
  );
}

/**
 * Retrouve ou crée le dossier cible à la racine de Google Drive.
 * @param {string} folderName
 * @return {GoogleAppsScript.Drive.Folder}
 */
function getOrCreateBackupFolder_(folderName) {
  var folders = DriveApp.getFoldersByName(folderName);
  if (folders.hasNext()) {
    return folders.next();
  }
  return DriveApp.createFolder(folderName);
}

/**
 * Conserve uniquement les `maxToKeep` copies FinDash les plus récentes dans le dossier.
 * @param {GoogleAppsScript.Drive.Folder} folder
 * @param {number} maxToKeep
 * @return {number} Nombre d'archives mises à la corbeille
 */
function rotateOldBackups_(folder, maxToKeep) {
  var filesIterator = folder.getFiles();
  var copies = [];

  while (filesIterator.hasNext()) {
    var file = filesIterator.next();
    if (file.isTrashed()) continue;
    var name = file.getName() || '';
    if (name.indexOf(BACKUP_FILE_PREFIX) !== 0) continue;

    copies.push({
      file: file,
      createdMs: file.getDateCreated().getTime(),
      name: name,
    });
  }

  // Tri décroissant : les plus récentes en premier
  copies.sort(function (a, b) {
    if (b.createdMs !== a.createdMs) {
      return b.createdMs - a.createdMs;
    }
    return b.name.localeCompare(a.name);
  });

  var trashed = 0;
  for (var i = maxToKeep; i < copies.length; i++) {
    copies[i].file.setTrashed(true);
    trashed++;
  }
  return trashed;
}
